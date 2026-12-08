/**
 * Drops de sneakers y collectibles (Koyrax): lee RSS públicos de blogs de lanzamientos (solo los que
 * robots.txt permite, con User-Agent identificado y pausa entre lecturas), se queda con lo rentable y por
 * llegar, y lo manda al Worker, que publica la tarjeta en #releases-sneakers / #releases-collectibles.
 * Webs con antibots (respuesta 202/403 o sin RSS) se saltan: nunca se esquivan.
 * La reventa de StockX/GOAT llegará vía Apify cuando haya APIFY_TOKEN; la de eBay, con EBAY_APP_ID.
 */
import {
  collectibleFromEntry,
  isProfitable,
  isUpcoming,
  mergeDrops,
  parseDropFeed,
  sneakerFromEntry,
  type Drop,
  type FeedEntry,
  type Vertical,
} from "@gira/core";
import { existsSync, readFileSync } from "node:fs";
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

const now = new Date();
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
  const keep = mergeDrops(drops).filter((d) => isUpcoming(d, now) && isProfitable(d));
  console.log(`${vertical}: ${keep.length} drops rentables por llegar${keep.length ? ` (${keep.map((d) => d.name).slice(0, 8).join(" · ")})` : ""}`);
  // Siempre: aunque no haya nada nuevo, el Worker archiva los pasados y retira lo que ya no cumple.
  console.log(JSON.stringify(await gira(`/enrich/drops`, { vertical, items: keep })));
}
