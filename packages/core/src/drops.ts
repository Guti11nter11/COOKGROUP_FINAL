/**
 * Drops de sneakers y collectibles (Koyrax): lectura de RSS públicos de blogs de lanzamientos, filtro de
 * lo rentable y la tarjeta de Koyrax. Funciones puras; el trabajo de Actions lee los feeds y el Worker
 * publica. Solo información: nada de compra automática, raffles con bots ni cuentas.
 */
import { KOYRAX, koyraxCard, multiplier, riskDot, riskFromMultiplier, type KoyraxEmbed } from "./brand";

export type Vertical = "sneakers" | "collectibles";

export interface DropLink {
  label: string;
  url: string;
  /** Hora del drop en esa tienda (texto ya formateado), si se conoce. */
  time?: string;
}

export interface Drop {
  /** Clave estable: vertical + SKU o nombre normalizado. */
  id: string;
  vertical: Vertical;
  name: string;
  /** Día del drop (YYYY-MM-DD) o, si solo se sabe el mes, null y `when` con «December 2026». */
  date: string | null;
  when?: string | null;
  sku?: string | null;
  /** Precio oficial. */
  retail?: { amount: number; currency: string } | null;
  /** Reventa (StockX/GOAT/eBay/Cardmarket) en la moneda del retail. */
  resale?: { low: number; high?: number | null; source: string } | null;
  /** Colaboración que hace rentable el drop (Travis Scott, Off-White…). */
  collab?: string | null;
  bestSizes?: string[];
  buyLimit?: string | null;
  /** Tiendas, raffles y páginas oficiales del drop. */
  links: DropLink[];
  /** Qué hace falta (cuenta, membership, registro, raffle…), una línea por nota. */
  notes?: string[];
  /** Modelo muy demandado aunque no sea colaboración (Kobe Protro, AJ11…). */
  hype?: string | null;
  image?: string | null;
  /** Artículo de donde sale (blog de lanzamientos). */
  source: string;
}

/**
 * Colaboraciones y su riesgo sin datos de reventa (1 muy bueno … 5 malo; admite medios puntos). Valores del
 * propietario (07-12): Off-White 2, BAPE 4.5.
 */
export const HYPE_COLLABS: { name: string; re: RegExp; risk: number }[] = [
  { name: "Travis Scott", re: /travis scott|cactus jack/i, risk: 1.5 },
  { name: "Dior", re: /\bdior\b/i, risk: 1.5 },
  { name: "Louis Vuitton", re: /louis vuitton/i, risk: 1.5 },
  { name: "Off-White", re: /off-white|off white|virgil abloh/i, risk: 2 },
  { name: "Fragment", re: /\bfragment\b|hiroshi fujiwara/i, risk: 2 },
  { name: "Union", re: /\bunion (la|los angeles)\b|\bunion x\b|x union\b/i, risk: 2 },
  { name: "A Ma Maniére", re: /a ma mani[eè]re/i, risk: 2 },
  { name: "CPFM", re: /cactus plant flea market|\bcpfm\b/i, risk: 2 },
  { name: "Trophy Room", re: /trophy room/i, risk: 2 },
  { name: "Nigo", re: /\bnigo\b|human made/i, risk: 2.5 },
  { name: "Supreme", re: /\bsupreme\b/i, risk: 2.5 },
  { name: "sacai", re: /\bsacai\b/i, risk: 2.5 },
  { name: "KAWS", re: /\bkaws\b/i, risk: 2.5 },
  { name: "Corteiz", re: /corteiz/i, risk: 2.5 },
  { name: "Concepts", re: /\bconcepts\b/i, risk: 2.5 },
  { name: "JJJJound", re: /jjjjound/i, risk: 2.5 },
  { name: "Bad Bunny", re: /bad bunny/i, risk: 2.5 },
  { name: "Stüssy", re: /st[üu]ssy/i, risk: 3 },
  { name: "Comme des Garçons", re: /comme des gar[çc]ons|\bcdg\b/i, risk: 3 },
  { name: "Wales Bonner", re: /wales bonner/i, risk: 3 },
  { name: "BAPE", re: /\bbape\b|a bathing ape|baby milo/i, risk: 4.5 },
];

/**
 * Modelos sin colaboración que se revenden bien por sí mismos (07-12: «si es muy famosa y la gente la
 * quiere»). Riesgo estimado hasta tener datos de StockX/GOAT; los de ≤ 2.5 se publican.
 */
export const HYPE_MODELS: { name: string; re: RegExp; risk: number }[] = [
  { name: "Kobe Protro", re: /kobe (?:\d+ )?protro|kobe \d+ protro/i, risk: 2 },
  { name: "Air Jordan 11 Retro", re: /air jordan 11\b(?!.*\blow\b)/i, risk: 2.5 },
  { name: "Air Jordan 4 Retro", re: /air jordan 4\b(?!.*\b(rm|remastered|net|slim)\b)/i, risk: 2.5 },
  { name: "Air Jordan 1 High OG", re: /air jordan 1 (?:retro )?high og/i, risk: 2.5 },
  { name: "Air Jordan 3 Retro", re: /air jordan 3\b/i, risk: 3 },
  { name: "Nike SB Dunk Low", re: /\bsb dunk low\b/i, risk: 3 },
];
const hypeOf = (text: string) => HYPE_MODELS.find((m) => m.re.test(text)) ?? null;

/** Solo zapatillas (fuera ropa, figuras, juguetes o exposiciones): marca o modelo de calzado en el título. */
export const SNEAKER_WORDS =
  /\b(bape sta|sk8 sta|court sta|road sta|nike|jordan|air max|air force|dunk|sb\b|adidas|yeezy|samba|gazelle|campus|superstar|new balance|nb\s?\d|asics|gel-|salomon|puma|reebok|converse|vans|on running|hoka|mizuno|saucony|clarks|timberland|ugg|crocs|birkenstock|sneakers?|shoes?|footwear|kicks)\b/i;

export const collabOf = (text: string) => HYPE_COLLABS.find((c) => c.re.test(text))?.name ?? null;
const collabRisk = (name: string | null | undefined) => HYPE_COLLABS.find((c) => c.name === name)?.risk ?? null;

/** Multiplicador de reventa sobre el precio oficial, si hay datos. */
export function dropMultiplier(d: Pick<Drop, "retail" | "resale">): { low: number; high: number | null } | null {
  if (!d.retail?.amount || !d.resale?.low) return null;
  const r = (n: number) => Math.round((n / d.retail!.amount) * 10) / 10;
  return { low: r(d.resale.low), high: d.resale.high ? r(d.resale.high) : null };
}

/** Riesgo 1-5: con reventa, por el multiplicador; sin ella, una colaboración top es 2 y lo demás 4. */
export function dropRisk(d: Drop): number {
  const m = dropMultiplier(d);
  if (m) return riskFromMultiplier(m.low, m.high);
  const base = collabRisk(d.collab) ?? HYPE_MODELS.find((h) => h.name === d.hype)?.risk ?? 4;
  // Colaboración sobre un modelo muy demandado: medio punto mejor.
  return d.collab && d.hype ? Math.max(1, base - 0.5) : base;
}

/** Solo drops rentables: reventa ≥ 1,3× o, sin datos aún, colaboración top. */
export function isProfitable(d: Drop): boolean {
  const m = dropMultiplier(d);
  if (m) return m.low >= 1.3 || (m.high ?? 0) >= 1.6;
  return d.vertical === "sneakers" ? dropRisk(d) <= 2.5 : !!d.collab || COLLECTIBLE_HYPE.test(d.name);
}

/** Collectibles que se revenden bien por sí mismos (sin colaboración). */
export const COLLECTIBLE_HYPE =
  /pok[eé]mon.*(elite trainer box|\betb\b|booster (box|bundle)|ultra[- ]premium|super[- ]premium|collection box|151|prismatic)|pok[eé]mon center exclusive|labubu|the monsters|pop mart.*(secret|limited)|\bkaws\b|red line club|\brlc\b|funko.*(exclusive|convention|sdcc|nycc|limited edition)/i;

// ── RSS ────────────────────────────────────────────────────────────────────────────────────────────

export interface FeedEntry {
  title: string;
  link: string;
  pubDate: string;
  /** Texto plano de description + content:encoded. */
  text: string;
  categories: string[];
  image: string | null;
}

const ENT: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#039;": "'", "&apos;": "'", "&nbsp;": " " };
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&[a-z]+;|&#0?39;/gi, (e) => ENT[e.toLowerCase()] ?? e);
}
const cdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
const plain = (s: string) => decodeEntities(cdata(s).replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

export function parseDropFeed(xml: string): FeedEntry[] {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, it]) => {
    const tag = (n: string) => new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, "i").exec(it!)?.[1] ?? "";
    const raw = `${cdata(tag("description"))}\n${cdata(tag("content:encoded"))}`;
    const img =
      /<(?:media:content|media:thumbnail|enclosure)\b[^>]*url="([^"]+)"/i.exec(it!)?.[1] ?? /<img\b[^>]*src="([^"]+)"/i.exec(raw)?.[1] ?? null;
    return {
      title: plain(tag("title")),
      link: plain(tag("link")),
      pubDate: plain(tag("pubDate")),
      text: plain(raw),
      categories: [...it!.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/gi)].map((m) => plain(m[1]!)),
      image: img ? decodeEntities(img) : null,
    };
  });
}

// ── Extracción ─────────────────────────────────────────────────────────────────────────────────────

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const monthIdx = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().slice(0, 3)));

/**
 * Fecha del drop: «Release Date: December 18, 2026» en el texto o «Releases/Dropping December 12th» en el
 * título. Sin año, el próximo a partir de la publicación. Solo mes: date null y when «December 2026».
 */
export function dropDate(title: string, text: string, published: Date): { date: string | null; when: string | null } {
  const pick = (re: RegExp, s: string) => re.exec(s);
  const exact =
    pick(new RegExp(`release date:?\\s*${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?`, "i"), text) ??
    pick(new RegExp(`(?:releas(?:es|ing)|drop(?:s|ping)|arriv(?:es|ing)|launch(?:es|ing)|available)\\s+(?:on\\s+)?${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?\\s*(\\d{4})?`, "i"), title) ??
    pick(new RegExp(`(?:releas(?:es|ing)|drop(?:s|ping)|arriv(?:es|ing)|launch(?:es|ing)|available)\\s+(?:on\\s+)?${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?\\s*(\\d{4})?`, "i"), text);
  if (exact) {
    const mi = monthIdx(exact[1]!);
    const day = Number(exact[2]);
    let year = exact[3] ? Number(exact[3]) : published.getUTCFullYear();
    if (!exact[3] && Date.UTC(year, mi, day) < published.getTime() - 30 * 86_400_000) year++;
    if (mi >= 0 && day >= 1 && day <= 31) return { date: `${year}-${String(mi + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`, when: null };
  }
  const month =
    pick(new RegExp(`(?:release date:?|releas(?:es|ing)|drop(?:s|ping)|arriv(?:es|ing)|launch(?:es|ing))\\s+(?:in\\s+)?${MONTH_RE}\\s+(\\d{4})`, "i"), `${title}\n${text}`) ??
    pick(new RegExp(`(?:releas(?:es|ing)|drop(?:s|ping))\\s+(?:in\\s+)?(spring|summer|fall|autumn|winter|holiday)\\s+(\\d{4})`, "i"), `${title}\n${text}`);
  if (month) {
    const mi = monthIdx(month[1]!);
    const label = mi >= 0 ? MONTHS[mi]![0]!.toUpperCase() + MONTHS[mi]!.slice(1) : month[1]![0]!.toUpperCase() + month[1]!.slice(1).toLowerCase();
    return { date: null, when: `${label} ${month[2]}` };
  }
  return { date: null, when: null };
}

/** Precio oficial: «Price: $200», «Retail: €150», «$300 USD». */
export function dropPrice(text: string): { amount: number; currency: string } | null {
  const m =
    /(?:price|retail(?: price)?|msrp)\s*:?\s*([$€£])\s?(\d{1,4}(?:[.,]\d{2})?)/i.exec(text) ??
    /([$€£])\s?(\d{2,4}(?:\.\d{2})?)\s*(?:usd|eur|gbp)?\b/i.exec(text);
  if (!m) return null;
  return { amount: Number(m[2]!.replace(",", ".")), currency: { $: "USD", "€": "EUR", "£": "GBP" }[m[1] as "$"]! };
}

/** Style Code / SKU: Nike «IO8205-300», adidas «JR1234» (solo tras «Style Code»/«SKU»), New Balance «U9060AAA». */
export function dropSku(text: string): string | null {
  const labelled = /(?:style code|style #|sku|product code|art(?:icle)?\.? ?(?:no|#))\s*:?\s*([A-Z0-9]{2,10}(?:-[A-Z0-9]{3})?)\b/i.exec(text);
  if (labelled && /\d/.test(labelled[1]!)) return labelled[1]!.toUpperCase();
  return /\b([A-Z]{2}\d{4}-\d{3})\b/.exec(text)?.[1] ?? null;
}

/** Nombre limpio del drop: sin «Releases December 2026», «Dropping …» ni comillas tipográficas raras. */
export function dropName(title: string): string {
  return title
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s*[-–—:|]?\s*(?:official\s+(?:images|look)|first\s+look|detailed\s+look|on[- ]feet).*$/i, "")
    .replace(new RegExp(`(?:^|\\s+)(?:releas(?:es|ing)|drop(?:s|ping)|arriv(?:es|ing)|launch(?:es|ing)|coming|available)\\b.*$`, "i"), "")
    .replace(/\s+/g, " ")
    .trim();
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80);

/** Tiendas de lanzamientos (páginas públicas de calendario o app) y la hora habitual si es fija. */
const STORES: { re: RegExp; label: string; url: string; time?: string }[] = [
  { re: /snkrs|nike(\.com)?\b/i, label: "Nike SNKRS", url: "https://www.nike.com/launch", time: "10:00 CET (EU) · 10:00 ET (US)" },
  { re: /adidas|confirmed/i, label: "adidas CONFIRMED", url: "https://www.adidas.com/us/release-dates" },
  { re: /foot ?locker|flx/i, label: "Foot Locker", url: "https://www.footlocker.com/release-dates" },
  { re: /end\.?( launches| clothing)?\b/i, label: "END. Launches (raffle)", url: "https://launches.endclothing.com/" },
  { re: /sneakersnstuff|\bsns\b/i, label: "SNS", url: "https://www.sneakersnstuff.com/" },
  { re: /kith/i, label: "Kith", url: "https://kith.com/" },
  { re: /new balance/i, label: "New Balance", url: "https://www.newbalance.com/" },
  { re: /asics/i, label: "ASICS", url: "https://www.asics.com/" },
];

/**
 * Dónde sale: lo que diga el artículo («Where to Buy: SNKRS, Foot Locker») y, si no dice nada, las tiendas
 * habituales de la marca (Nike/Jordan → SNKRS + Foot Locker + END.; adidas → CONFIRMED + END.).
 */
export function storesFor(title: string, text: string): DropLink[] {
  const where = /where to buy:?\s*([^\n]{2,160}?)(?:more info|$|\n)/i.exec(text)?.[1] ?? "";
  const picked = STORES.filter((st) => st.re.test(where));
  const brand = /nike|jordan|kobe|dunk/i.test(title) ? ["Nike SNKRS", "Foot Locker", "END. Launches (raffle)"] : /adidas|yeezy|samba/i.test(title) ? ["adidas CONFIRMED", "END. Launches (raffle)"] : /new balance/i.test(title) ? ["New Balance", "END. Launches (raffle)"] : /asics/i.test(title) ? ["ASICS", "END. Launches (raffle)"] : [];
  const list = picked.length ? picked : STORES.filter((st) => brand.includes(st.label));
  return list.map((st) => ({ label: st.label, url: st.url, ...(st.time ? { time: st.time } : {}) }));
}

/** Drop de sneakers desde una entrada de RSS (o null si no parece un lanzamiento con fecha). */
export function sneakerFromEntry(e: FeedEntry, now: Date): Drop | null {
  // Resúmenes («…, And More Releasing This Week», «Release Dates»): no son un drop.
  if (/\band more\b|this week'?s releases|release dates\b|sneaker releases/i.test(e.title)) return null;
  // Exposiciones, tiendas, eventos o campañas: no son un producto a la venta.
  if (/\b(exhibition|exhibit|pop-?up|store opening|flagship|museum|campaign|lookbook|documentary|film|event)\b/i.test(e.title)) return null;
  // Solo zapatillas: ropa, figuras o juguetes de una marca (p. ej. «Baby Milo Gets A Dr. Doom») fuera.
  if (!SNEAKER_WORDS.test(`${e.title} ${e.categories.join(" ")}`)) return null;
  const published = Number.isNaN(Date.parse(e.pubDate)) ? now : new Date(e.pubDate);
  const { date, when } = dropDate(e.title, e.text, published);
  if (!date && !when) return null;
  const name = dropName(e.title);
  if (name.length < 6) return null;
  const sku = dropSku(e.text);
  return {
    id: `sneakers:${sku ?? slug(name)}`,
    vertical: "sneakers",
    name,
    date,
    when,
    sku,
    retail: dropPrice(e.text),
    resale: null,
    collab: collabOf(`${e.title}\n${e.categories.join(" ")}`),
    hype: hypeOf(e.title)?.name ?? null,
    links: storesFor(e.title, e.text),
    image: e.image,
    source: e.link,
  };
}

/** Drop todavía por llegar (o de hoy). Los de solo mes valen hasta que acaba ese mes. */
export function isUpcoming(d: Pick<Drop, "date" | "when">, now: Date): boolean {
  const today = now.toISOString().slice(0, 10);
  if (d.date) return d.date >= today;
  const m = /^([A-Za-z]+) (\d{4})$/.exec(d.when ?? "");
  if (!m) return false;
  const mi = monthIdx(m[1]!);
  if (mi < 0) return Number(m[2]) >= now.getUTCFullYear();
  return Date.UTC(Number(m[2]), mi + 1, 1) > now.getTime();
}

/** Une el mismo drop leído en varios blogs: se queda con los datos más completos. */
export function mergeDrops(drops: Drop[]): Drop[] {
  const byKey = new Map<string, Drop>();
  for (const d of drops) {
    const own = d.sku ? `${d.vertical}:${d.sku}` : d.id;
    const k = byKey.has(own) ? own : ([...byKey].find(([, x]) => x.vertical === d.vertical && slug(x.name) === slug(d.name))?.[0] ?? own);
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, d);
      continue;
    }
    const merged: Drop = {
      ...prev,
      date: prev.date ?? d.date,
      when: prev.date ?? d.date ? null : prev.when ?? d.when,
      sku: prev.sku ?? d.sku,
      retail: prev.retail ?? d.retail,
      resale: prev.resale ?? d.resale,
      collab: prev.collab ?? d.collab,
      hype: prev.hype ?? d.hype,
      notes: prev.notes ?? d.notes,
      image: prev.image ?? d.image,
      links: [...prev.links, ...d.links.filter((l) => !prev.links.some((p) => p.url === l.url))],
    };
    byKey.set(k, merged);
  }
  return [...byKey.values()];
}

// ── Tarjeta ────────────────────────────────────────────────────────────────────────────────────────

const SYM: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };
const price = (n: number, cur: string) => `${SYM[cur] ?? ""}${Number.isInteger(n) ? n : n.toFixed(2)}${SYM[cur] ? "" : ` ${cur}`}`;

/** Enlaces de reventa para comparar (búsquedas públicas, sin leer esas webs). */
export function resellLinks(d: Pick<Drop, "vertical" | "name" | "sku">): DropLink[] {
  const q = encodeURIComponent(d.sku ?? d.name);
  const n = encodeURIComponent(d.name);
  return d.vertical === "sneakers"
    ? [
        { label: "StockX", url: `https://stockx.com/search?s=${q}` },
        { label: "GOAT", url: `https://www.goat.com/search?query=${q}` },
      ]
    : [
        { label: "eBay (sold)", url: `https://www.ebay.com/sch/i.html?_nkw=${n}&LH_Sold=1&LH_Complete=1` },
        ...(/pok[eé]mon/i.test(d.name) ? [{ label: "Cardmarket", url: `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${n}` }] : []),
        { label: "StockX", url: `https://stockx.com/search?s=${n}` },
      ];
}

/** Nombre del canal o del mensaje: «🟢「12-12」travis-scott-x-air-jordan-1». */
export function dropDayMonth(d: Pick<Drop, "date">): string | null {
  return d.date ? `${d.date.slice(8, 10)}-${d.date.slice(5, 7)}` : null;
}

/** Tarjeta de Koyrax de un drop: la de sneakers (fecha, SKU, Risk, Price, Resell, Best Sizes, StockX/GOAT) o la de collectibles. */
export function renderDropCard(d: Drop, channelId?: string | null): KoyraxEmbed {
  const b = KOYRAX.bullet;
  const risk = dropRisk(d);
  const m = dropMultiplier(d);
  const cur = d.retail?.currency ?? "USD";
  const day = d.date ? `<t:${Math.floor(Date.parse(`${d.date}T15:00:00Z`) / 1000)}:D>` : d.when ?? "TBA";
  const resell = d.resale ? (d.resale.high && d.resale.high !== d.resale.low ? `${price(d.resale.low, cur)} - ${price(d.resale.high, cur)}` : price(d.resale.low, cur)) : "TBA";
  const links = (ls: DropLink[]) => ls.map((l) => `[${l.label}](${l.url})`).join(" · ");
  const lines =
    d.vertical === "sneakers"
      ? [
          `${KOYRAX.sale} **Release Date: ${day}**`,
          "",
          ...(d.collab ? [`${b} **Collab:** ${d.collab}`] : []),
          ...(d.hype && !d.collab ? [`${b} **Hype model:** ${d.hype} (estimate until resale data)`] : []),
          `${b} **SKU:** ${d.sku ?? "TBA"}`,
          `${b} **Risk:** ${riskDot(risk)} ${risk} / 5`,
          `${b} **Price:** ${d.retail ? price(d.retail.amount, cur) : "TBA"}`,
          `${b} **Resell Price:** ${resell}${m ? ` (${multiplier(m.low, m.high)})` : ""}`,
          `${b} **Best Sizes:** ${d.bestSizes?.length ? d.bestSizes.join(", ") : "TBA"}`,
        ]
      : [
          `${KOYRAX.sale} **Date: ${day}**`,
          "",
          `${b} **Risk:** ${riskDot(risk)} ${risk} / 5`,
          `${b} **Retail:** ${d.retail ? price(d.retail.amount, cur) : "TBA"}`,
          `${b} **Resell:** ${resell}`,
          `${b} **Buy Limit:** ${d.buyLimit ?? "TBA"}`,
          `${b} **Multiplier:** ${m ? multiplier(m.low, m.high) : "TBA"}`,
        ];
  return koyraxCard(
    d.name,
    [
      ...lines,
      ...(d.links.length
        ? ["", `** ${KOYRAX.exclusive} Drop Times & Links ${KOYRAX.exclusive}**`, ...d.links.map((l) => `${KOYRAX.point} [${l.label}](${l.url})${l.time ? ` · ${l.time}` : ""}`)]
        : []),
      ...(d.notes?.length ? ["", ...d.notes.map((n) => `ℹ️ ${n}`)] : []),
      "",
      `${KOYRAX.links} **RESELL LINKS**`,
      links(resellLinks(d)),
      `-# Source: [article](${d.source})`,
    ],
    { url: d.source, thumbnail: d.image, channelId },
  );
}

/** Drop de collectibles desde una entrada de RSS: solo productos que se revenden bien y con fecha. */
export function collectibleFromEntry(e: FeedEntry, now: Date): Drop | null {
  if (!COLLECTIBLE_HYPE.test(e.title)) return null;
  const published = Number.isNaN(Date.parse(e.pubDate)) ? now : new Date(e.pubDate);
  const { date, when } = dropDate(e.title, e.text, published);
  if (!date && !when) return null;
  const name = dropName(e.title).replace(/^(?:pok[eé]mon tcg:\s*)/i, "Pokémon TCG ");
  const limit = /(?:limit(?:ed)? (?:of |to )?|max(?:imum)? (?:of )?)(\d{1,2}) (?:per (?:customer|order|person|household))/i.exec(e.text);
  return {
    id: `collectibles:${slug(name)}`,
    vertical: "collectibles",
    name,
    date,
    when,
    retail: dropPrice(e.text),
    resale: null,
    collab: collabOf(e.title),
    buyLimit: limit ? `${limit[1]} per order` : null,
    links: [],
    image: e.image,
    source: e.link,
  };
}

// ── Reventa de StockX (actor público de Apify rl1987/stockx-api-scraper) ─────────────────────────

/** Lo que usamos de un producto del actor (modo search con includeDetails). */
export interface StockxItem {
  name?: string;
  title?: string;
  styleId?: string | null;
  currency?: string;
  lowestAsk?: number | null;
  lastSale?: number | null;
  productUrl?: string;
  variantSizes?: { size?: string | number; lowestAsk?: number | null; lastSale?: number | null; salesLast72Hours?: number | null }[];
}

const skuKey = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Reventa y Best Sizes de un drop a partir de los resultados de StockX. Solo vale el producto con el
 * mismo SKU (nunca uno «parecido»). Por talla, la última venta y, si no la hay (antes del drop), la
 * oferta más baja. Reventa = tramo central de las tallas (p25-p75); Best Sizes = las 3 tallas más
 * caras que pagan al menos ×1,3 el retail. null si no hay SKU, producto o precios.
 */
export function stockxResale(
  d: Pick<Drop, "sku" | "retail">,
  items: StockxItem[],
): { resale: NonNullable<Drop["resale"]>; bestSizes: string[]; url: string | null } | null {
  const sku = skuKey(d.sku);
  if (!sku) return null;
  const it = items.find((i) => skuKey(i.styleId) === sku);
  if (!it) return null;
  if (d.retail?.currency && it.currency && it.currency.toUpperCase() !== d.retail.currency.toUpperCase()) return null;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  const sizes = (it.variantSizes ?? [])
    .map((v) => ({ size: String(v.size ?? "").trim(), price: ok(v.lastSale) ? v.lastSale : ok(v.lowestAsk) ? v.lowestAsk : null }))
    .filter((v): v is { size: string; price: number } => !!v.size && v.price !== null);
  const prices = sizes.map((s) => s.price).sort((a, b) => a - b);
  if (!prices.length) {
    const p = ok(it.lastSale) ? it.lastSale : ok(it.lowestAsk) ? it.lowestAsk : null;
    return p ? { resale: { low: Math.round(p), high: null, source: "StockX" }, bestSizes: [], url: it.productUrl ?? null } : null;
  }
  const q = (f: number) => prices[Math.min(prices.length - 1, Math.floor(f * (prices.length - 1)))]!;
  const low = Math.round(q(0.25));
  const high = Math.round(q(0.75));
  const floor = (d.retail?.amount ?? 0) * 1.3;
  const bestSizes = sizes
    .filter((s) => s.price >= floor)
    .sort((a, b) => b.price - a.price)
    .slice(0, 3)
    .map((s) => s.size);
  return { resale: { low, high: high > low ? high : null, source: "StockX" }, bestSizes, url: it.productUrl ?? null };
}
