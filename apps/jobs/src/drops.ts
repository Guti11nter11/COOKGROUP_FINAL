/**
 * Drops de sneakers y collectibles (Koyrax): lee RSS públicos de blogs de lanzamientos (solo los que
 * robots.txt permite, con User-Agent identificado y pausa entre lecturas), se queda con lo rentable y por
 * llegar, y lo manda al Worker, que publica la tarjeta en #releases-sneakers / #releases-collectibles.
 * Webs con antibots (respuesta 202/403 o sin RSS) se saltan: nunca se esquivan.
 * Reventa de StockX (sneakers): actor público de Apify, una vez al día (pasada de la mañana) y con el freno
 * de gasto de apify.ts; el Worker conserva la última reventa en las demás pasadas. La de eBay, con EBAY_APP_ID.
 */
import {
  collectibleFromEntry,
  isProfitable,
  isUpcoming,
  mergeDrops,
  parseDropFeed,
  sneakerFromEntry,
  stockxResale,
  type StockxItem,
  type Drop,
  type FeedEntry,
  type Vertical,
} from "@gira/core";
import { existsSync, readFileSync } from "node:fs";
import { apifyAllowed, runActor } from "./apify";
import { gira, UA } from "./gira-client";
import { robotsAllows } from "./sports-lib";

const FEEDS: Record<Vertical, string[]> = {
  sneakers: ["https://sneakernews.com/feed/", "https://www.sneakerfiles.com/feed/", "https://hypebeast.com/footwear/feed"],
  collectibles: ["https://pokemonblog.com/feed/", "https://www.thetoyinsider.com/feed", "https://www.dexerto.com/pokemon/feed/"],
};
const FROM: Record<Vertical, (e: FeedEntry, now: Date) => Drop | null> = { sneakers: sneakerFromEntry, collectibles: collectibleFromEntry };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const robots = new Map<string, string | null>();
async function allowed(url: string): Promise<boolean> {
  const u = new URL(url);
  if (!robots.has(u.origin)) {
    const r = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }).catch(() => null);
    robots.set(u.origin, r?.ok ? await r.text() : null);
  }
  const rb = robots.get(u.origin);
  return !rb || robotsAllows(rb, u.pathname);
}

/** Actor público de StockX (sin saltos de antibots): por SKU, con precios por talla. */
const STOCKX_ACTOR = "rl1987/stockx-api-scraper";
/** Como mucho tantos sneakers por día y coste previsto de cada uno (búsqueda + detalle ≈ 0,01 $). */
const STOCKX_MAX = 12;
const STOCKX_COST_USD = 0.02;

/** Reventa y Best Sizes de StockX para los sneakers con SKU; deja los demás como están. */
async function withStockx(drops: Drop[]): Promise<Drop[]> {
  const todo = drops.filter((d) => d.sku).slice(0, STOCKX_MAX);
  if (!process.env.APIFY_TOKEN || !todo.length) return drops;
  const gate = await apifyAllowed(todo.length * STOCKX_COST_USD);
  if (!gate.ok) {
    console.log(`StockX: sin cupo de Apify (hoy ${gate.today ?? "?"} $, mes ${gate.month ?? "?"} $), se salta`);
    return drops;
  }
  let found = 0;
  const out = new Map<string, Drop>();
  for (const d of todo) {
    const items = await runActor<StockxItem>(
      STOCKX_ACTOR,
      { mode: "search", q: d.sku, includeDetails: true, maxItems: 3, currency: d.retail?.currency ?? "USD" },
      { maxItems: 3, timeoutSecs: 120 },
    ).catch((e: Error) => (console.log(`StockX: ${e.message}`), [] as StockxItem[]));
    const r = stockxResale(d, items);
    if (r) {
      found++;
      out.set(d.id, { ...d, resale: r.resale, bestSizes: r.bestSizes.length ? r.bestSizes : d.bestSizes });
    }
  }
  console.log(`StockX: ${found}/${todo.length} sneakers con reventa`);
  return drops.map((d) => out.get(d.id) ?? d);
}

const now = new Date();
// Apify, una vez al día: en la pasada de la mañana (antes de las 12 UTC) o a mano con STOCKX=1.
const stockxRun = now.getUTCHours() < 12 || process.env.STOCKX === "1";
for (const vertical of Object.keys(FEEDS) as Vertical[]) {
  const drops: Drop[] = [];
  for (const url of FEEDS[vertical]) {
    const host = new URL(url).hostname;
    if (!(await allowed(url))) {
      console.log(`${vertical} · ${host}: robots.txt no lo permite, se salta`);
      continue;
    }
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml" }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    const xml = res?.status === 200 ? await res.text() : "";
    const entries = /<rss|<feed/i.test(xml) ? parseDropFeed(xml) : [];
    const found = entries.map((e) => FROM[vertical](e, now)).filter((d): d is Drop => !!d);
    console.log(`${vertical} · ${host}: HTTP ${res?.status ?? "sin respuesta"} · ${entries.length} artículos · ${found.length} lanzamientos`);
    drops.push(...found);
    await sleep(3000);
  }
  // Lanzamientos verificados a mano (data/collectibles.json, data/sneakers.json): productos, tiendas y notas.
  const curated = `data/${vertical}.json`;
  if (existsSync(curated)) drops.push(...(JSON.parse(readFileSync(curated, "utf8")) as { items: Drop[] }).items.map((d) => ({ ...d, vertical })));
  let keep = mergeDrops(drops).filter((d) => isUpcoming(d, now) && isProfitable(d));
  // Con la reventa real van todos al Worker: él retira (y recuerda) los que no pagan.
  if (vertical === "sneakers" && stockxRun) keep = await withStockx(keep);
  console.log(`${vertical}: ${keep.length} drops rentables por llegar${keep.length ? ` (${keep.map((d) => d.name).slice(0, 8).join(" · ")})` : ""}`);
  // Siempre: aunque no haya nada nuevo, el Worker archiva los pasados y retira lo que ya no cumple.
  console.log(JSON.stringify(await gira(`/enrich/drops`, { vertical, items: keep })));
}
