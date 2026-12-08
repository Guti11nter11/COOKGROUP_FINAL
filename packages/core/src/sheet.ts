import { presaleGuide, type SaleKind } from "./presale";
import { isPackageName, stripQueueToken, type SaleWindow, type Show } from "./ticketmaster";
import { accessFor, type PresaleAccess } from "./inbox";
import fanclubs from "../../../data/fanclubs.json";
import { KOYRAX, koyraxCard, multiplier, riskDot, riskFromMultiplier, type KoyraxEmbed } from "./brand";

/** Nombre de canal de Discord para una entidad: "Guns N' Roses" → "guns-n-roses". */
export function channelSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 90) || "artista"
  );
}

/** Bandera de un código de país ISO ("ES" → 🇪🇸). */
export function flag(cc: string): string {
  if (!/^[A-Z]{2}$/.test(cc)) return "🏳️";
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Número de entradas por persona más repetido en los textos de límite. */
export function ticketLimitNumber(texts: (string | null | undefined)[]): number | null {
  const counts = new Map<number, number>();
  for (const t of texts) {
    const m = t ? /(\d{1,2})\s*(tickets?|entradas|billets|biglietti|biljetter|billetter|karten|tickets)/i.exec(t) ?? /(?:max(?:imum)? of|l[ií]mite de|m[aá]ximo de)\s*(\d{1,2})/i.exec(t) : null;
    const n = m ? Number(m[1]) : NaN;
    if (n > 0) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

const FESTIVAL_RE =
  /\b(festival|fest|weekend|day pass|\d[- ]?day|tagesticket|dagsbillett|dagbillett|abono|pase de \d|camping|metal meeting|open air|combi|combo|full pass|day tickets?|(mon|tues|wednes|thurs|fri|satur|sun)day tickets?|dagticket|tageskarte|graspop|hellfest|wacken|rock am ring|rock im park|nova rock|download)\b/i;
const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Fechas que pertenecen a la ficha de un artista: sin variantes (VIP, hotel, parking…) ni listados de
 * festivales ajenos en los que solo actúa (esos van en la ficha del festival).
 */
export function sheetShows(artistName: string, shows: Show[], tier?: number): Show[] {
  // Artistas ⭐: solo sus conciertos en España (decisión del propietario, 2026-11-15).
  if (tier === 1) shows = shows.filter((s) => s.venue.country === "ES");
  const me = fold(artistName);
  const slug = me.replace(/[^a-z0-9]+/g, "-");
  const mine = (s: Show) => fold(s.name).includes(me) || fold(s.url).includes(slug);
  const kept = shows.filter(
    (s) =>
      !s.isPackage &&
      !isPackageName(s.name) &&
      !/[/-](package|packages|vip-package|hospitality|premium)[-/]|\/(mastercard|amex|citi)?-?preferred(-seating|-tickets)?(\/|\?|$)|queue-it\.|eventtravel\./i.test(s.url) &&
      !(FESTIVAL_RE.test(s.name) && !fold(s.name).includes(me)) &&
      // Cartel de varios artistas que no lo nombra: es telonero en el concierto de otro (en deporte,
      // un partido lista a los dos equipos y no se toca).
      !(s.segment !== "Sports" && !mine(s) && s.attractionIds.length > 1),
  );
  // Misma fecha y recinto listados dos veces (p. ej. el día del festival y el concierto): se queda el del artista.
  const byDate = new Map<string, Show>();
  for (const s of kept) {
    const k = `${s.venue.tmId}|${s.localDate}`;
    const prev = byDate.get(k);
    if (!prev || (!mine(prev) && mine(s))) byDate.set(k, s);
  }
  const once = kept.filter((s) => byDate.get(`${s.venue.tmId}|${s.localDate}`) === s);
  // Ticketmaster lista a veces el mismo concierto también desde otra fuente (ids que empiezan por «Z»,
  // otro id de recinto y una venta general de relleno): si existe el listado propio, ese sobra.
  const other = (s: Show) => /^Z/.test(s.sourceId);
  const at = (s: Show) => `${fold(s.venue.city).trim()}|${s.localDate}`;
  const own = new Set(once.filter((s) => !other(s)).map(at));
  const kept2 = once.filter((s) => !other(s) || !own.has(at(s)));
  // La misma fecha listada aparte para una preventa (…/event/id/mastercard-presale, otro id de recinto):
  // una sola fecha con el enlace normal (el más corto) y las ventas de las dos.
  const out: Show[] = [];
  const same = new Map<string, number>();
  for (const s of kept2) {
    const k = `${at(s)}|${fold(s.venue.name).trim()}|${s.startsAt ?? ""}`;
    const i = same.get(k);
    if (i === undefined) {
      same.set(k, out.push(s) - 1);
      continue;
    }
    const prev = out[i]!;
    const [keep, drop] = prev.url.length <= s.url.length ? [prev, s] : [s, prev];
    out[i] = { ...keep, sales: [...keep.sales, ...drop.sales.filter((w) => !keep.sales.some((x) => x.label === w.label && x.startsAt === w.startsAt))] };
  }
  return out;
}

/** Promociones sobre un evento ya a la venta (no son una salida de entradas). */
export const PROMO =
  /(holiday|gift|black friday|cyber monday|day of show|promo|\boffer\b|discount|\bdeal\b|flash sale|2 ?for ?1|\bbogo\b|buy one|student|military|teacher|nurse|first responder|group sales?|upsell|add-?on|parking|merch|hotel|package|paquetes?|\bplatinum\b|\bpremium\b|meet ?(&|and) ?greet|upgrade|last chance|lucky seat|ticket drop|\$\d+ tickets|value tickets|price drop)/i;

/**
 * Ventanas que sirven para conseguir entradas: preventas y venta general por llegar. Si la venta
 * general ya empezó, el evento ya está a la venta y lo que venga después (promociones, ofertas) no
 * cuenta. Tampoco la reventa oficial ni las promociones. Regla única para fichas, avisos y calendario.
 */
export function actionableSales(show: Pick<Show, "sales">, now: Date): SaleWindow[] {
  const t = now.getTime();
  // Una venta general que Ticketmaster pone antes de preventas conocidas (artista, tarjeta, operadora…)
  // es un dato de relleno (p. ej. U2 en recintos de SeatGeek): ni cuenta como salida ni las borra.
  const presales = show.sales.filter((w) => w.startsAt && !["general", "official_resale", "unknown"].includes(w.kind) && !PROMO.test(w.label));
  const bogus = (w: SaleWindow) => w.kind === "general" && !!w.startsAt && presales.some((p) => Date.parse(p.startsAt!) > Date.parse(w.startsAt!));
  if (show.sales.some((w) => w.kind === "general" && w.startsAt && Date.parse(w.startsAt) <= t && !bogus(w))) return [];
  return show.sales.filter(
    (w) =>
      !bogus(w) &&
      w.kind !== "official_resale" &&
      !PROMO.test(w.label) &&
      (w.kind !== "unknown" || SALE_WORDS.test(w.label)) &&
      (!w.startsAt || Date.parse(w.startsAt) > t),
  );
}
/** Una etiqueta desconocida solo cuenta si dice claramente que es una venta. */
const SALE_WORDS = /(pre-?sale|preventa|pré-?vente|vorverkauf|prevendita|on ?sale|onsale|public sale|venta|early access|verified|exclusive access|fan access|tickets? (go )?on sale)/i;

/** Una ficha está activa si alguna preventa o venta general está por llegar. */
export function isSheetActive(shows: Show[], now: Date): boolean {
  return shows.some((s) => actionableSales(s, now).length > 0);
}

/** Datos de enriquecimiento de una ficha (cada uno con su fuente). */
export interface VenueInfo {
  capacity: number | null;
}
export interface PriceInfo {
  min: number;
  max: number;
  currency: string;
  source: string;
  /** Precio por zona, si la fuente lo publica. */
  zones?: { name: string; price: number }[];
}
export interface ResaleInfo {
  /** Multiplicador estimado sobre el precio oficial. */
  low: number;
  high: number;
  confidence: "baja" | "media" | "alta";
  basis: string;
  /** Lo difícil que será conseguir entrada en la venta oficial. */
  difficulty?: "baja" | "media" | "alta" | "muy alta";
  /** Mercado actual por fecha muestreada (también de otros países, para comparar). */
  markets?: { country: string; city: string; localDate: string; median: number; p25: number; p75: number; currency: string; listings: number; source: string }[];
  /** Datos de reventa de giras anteriores (prensa), con su fuente. */
  history?: { text: string; source: string }[];
}
/** Enlace de registro/preventa encontrado en la web oficial del artista (Bandsintown, Laylo, Live Nation…). */
export interface SignupLink {
  url: string;
  label: string;
  city?: string | null;
  localDate?: string | null;
}
export interface SheetExtras {
  /** Enlaces de registro de la web oficial y la propia web. */
  signups?: SignupLink[];
  homepage?: string | null;
  /** Por id de recinto de Ticketmaster. */
  venues?: Record<string, VenueInfo>;
  /** Por id de evento (sourceId). */
  prices?: Record<string, PriceInfo>;
  resale?: ResaleInfo | null;
  /** Límite de entradas por persona encontrado en prensa, por país. */
  limits?: Record<string, number>;
  /** Otras ticketeras de venta oficial del artista (SeatGeek en EE. UU…), con su página. */
  ticketers?: { name: string; url: string }[];
  /** Códigos y enlaces de preventa que han llegado al correo del propietario (privado, nunca en registros públicos). */
  access?: PresaleAccess[];
}

const REQUIREMENT: Record<SaleKind, string> = {
  fanclub: "Fan club membership (usually paid)",
  artist: "Artist sign-up or code (email from the official website)",
  card: "Pay with the stated card",
  telco: "Mobile carrier customers (app or code)",
  platform: "Code sent by the platform (Spotify, PayPal…)",
  promoter: "Promoter sign-up (Live Nation, etc.)",
  ticketer: "Account and sign-up on the ticketing site",
  venue: "Venue sign-up or newsletter",
  registration: "Sign-up beforehand (not a purchase)",
  lottery: "Enter before the deadline",
  general: "Open to everyone",
  official_resale: "Official resale",
  unknown: "See the terms on the official page",
};

/** Solicitud («Request», ballot, sorteo): no es una compra por orden de llegada. */
const LOTTERY = "🎲 Request or ballot: enter before it closes (sometimes with your card); if you win, you are charged and get the tickets";

const TM_DOMAINS: Record<string, string> = {
  "ticketmaster.es": "ES", "ticketmaster.co.uk": "UK", "ticketmaster.ie": "IE", "ticketmaster.fr": "FR", "ticketmaster.de": "DE",
  "ticketmaster.it": "IT", "ticketmaster.nl": "NL", "ticketmaster.be": "BE", "ticketmaster.at": "AT", "ticketmaster.ch": "CH",
  "ticketmaster.dk": "DK", "ticketmaster.se": "SE", "ticketmaster.no": "NO", "ticketmaster.fi": "FI", "ticketmaster.pl": "PL",
  "ticketmaster.cz": "CZ", "ticketmaster.com": "US", "ticketmaster.com.mx": "MX",
};
/** Otras ticketeras de venta oficial (no de reventa). */
const PRIMARY: Record<string, string> = { "seatgeek.com": "SeatGeek", "axs.com": "AXS", "seetickets.com": "See Tickets", "dice.fm": "DICE" };

function ticketerName(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return TM_DOMAINS[host] ? `Ticketmaster ${TM_DOMAINS[host]}` : PRIMARY[host] ?? host;
  } catch {
    return "Official page";
  }
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const clean = (s: string) => s.replace(/\./g, "").replace(/,/g, "").replace(/\s+/g, " ").trim();
const showDay = (localDate: string) => clean(dayFmt.format(new Date(`${localDate}T12:00:00Z`)));

function mostCommon<T>(xs: T[]): T | undefined {
  const c = new Map<T, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Empaqueta bloques de texto en mensajes de Discord de como mucho `max` caracteres. */
function pack(blocks: string[], max = 1900): string[] {
  const out: string[] = [];
  let cur = "";
  for (const block of blocks) {
    const lines = block.length > max ? block.split("\n") : [block];
    for (const piece of lines) {
      const add = cur ? `\n\n${piece}` : piece;
      if (cur && cur.length + add.length > max) {
        out.push(cur);
        cur = piece;
      } else cur += add;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const CURRENCY: Record<string, string> = { EUR: "€", GBP: "£", USD: "$", CHF: "CHF", SEK: "kr", NOK: "kr", DKK: "kr", PLN: "zł", CZK: "Kč" };
const num = (n: number) => {
  const [int, dec] = (Number.isInteger(n) ? String(n) : n.toFixed(2)).split(".");
  return int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (dec ? `.${dec}` : "");
};
export function money(n: number, currency: string): string {
  const sym = CURRENCY[currency] ?? currency;
  return currency === "GBP" || currency === "USD" || currency === "EUR" ? `${sym}${num(n)}` : `${num(n)} ${sym}`;
}
const DIFFICULTY: Record<NonNullable<ResaleInfo["difficulty"]>, string> = { baja: "Low", media: "Medium", alta: "High", "muy alta": "Very High" };
const times = (n: number) => `×${n.toFixed(1)}`;

/** Preventas con código o tarjeta: se entra en la página del evento y aquí se dice de dónde sale el código. */
function codeLine(w: SaleWindow, country?: string): string {
  const guide = presaleGuide(w.label, country);
  const extra = w.url ? ` · [presale link](${w.url})` : "";
  if (guide) return `🔢 Event page + code: ${guide.how}${guide.url ? ` **[HERE](${guide.url})**` : ""}${extra}`;
  const generic: Partial<Record<SaleKind, string>> = {
    card: "the first digits of the stated card (you pay with it)",
    telco: "the code from the carrier app or website",
    platform: "the code the platform sends",
    promoter: "the promoter code (usually posted on its website or newsletter the day before)",
    ticketer: "the ticketing site code (account and follow the artist)",
    venue: "the venue newsletter code (subscribe on its website)",
  };
  return `🔢 Event page + code: ${generic[w.kind] ?? "the programme code (see Sign up)"}${extra}`;
}

/** Fan club confirmado de un artista (por nombre), o null. */
export function fanClub(artist: string): { club: string; url: string; price: string | null; how: string } | null {
  return (fanclubs.clubs as Record<string, { club: string; url: string; price: string | null; how: string }>)[fold(artist).trim()] ?? null;
}

/** Preventas que se abren con un enlace único enviado al registrado (no con la página del evento). */
const UNIQUE_LINK = new Set<SaleKind>(["fanclub", "artist", "registration", "lottery", "unknown"]);
/** A partir de cuántas fechas la ficha usa el formato compacto. */
const COMPACT_FROM = 8;
const ARTIST_KINDS = new Set<SaleKind>(["artist", "fanclub", "registration", "unknown", "lottery"]);
const linkDay = (d: string) => clean(new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${d}T12:00:00Z`)));
const ts = (iso: string, style = "F") => `<t:${Math.floor(Date.parse(iso) / 1000)}:${style}>`;

/** Nombre del país en mayúsculas para el bloque de precios. */
const COUNTRY: Record<string, string> = {
  ES: "SPAIN", GB: "UNITED KINGDOM", IE: "IRELAND", FR: "FRANCE", DE: "GERMANY", IT: "ITALY", NL: "NETHERLANDS", BE: "BELGIUM",
  AT: "AUSTRIA", CH: "SWITZERLAND", DK: "DENMARK", SE: "SWEDEN", NO: "NORWAY", FI: "FINLAND", PL: "POLAND", CZ: "CZECHIA",
  PT: "PORTUGAL", TR: "TURKEY", GR: "GREECE", HU: "HUNGARY", US: "USA", CA: "CANADA", MX: "MEXICO", BR: "BRAZIL",
  AR: "ARGENTINA", CL: "CHILE", CO: "COLOMBIA", PE: "PERU", UY: "URUGUAY", EC: "ECUADOR", CR: "COSTA RICA", PA: "PANAMA",
  GT: "GUATEMALA", PR: "PUERTO RICO", DO: "DOMINICAN REP.", AU: "AUSTRALIA", NZ: "NEW ZEALAND", JP: "JAPAN", KR: "SOUTH KOREA",
};
export const countryName = (cc: string) => COUNTRY[cc] ?? cc;

/**
 * Límite de entradas por persona: de la ticketera (por fecha) y, si no, de prensa (por país). Un país sin
 * dato toma el de la misma gira en otro país (suele ser el mismo en toda la gira).
 */
function limitText(live: Show[], limits: Record<string, number>): string | null {
  const byCountry = new Map<string, number>();
  for (const cc of new Set(live.map((s) => s.venue.country))) {
    const n = ticketLimitNumber(live.filter((s) => s.venue.country === cc).map((s) => s.ticketLimit)) ?? limits[cc] ?? null;
    if (n) byCountry.set(cc, n);
  }
  const fallback = mostCommon([...byCountry.values(), ...Object.values(limits)]);
  if (fallback) for (const cc of new Set(live.map((s) => s.venue.country))) if (!byCountry.has(cc)) byCountry.set(cc, fallback);
  const values = [...new Set(byCountry.values())];
  if (!values.length) return null;
  if (values.length === 1) return `**${values[0]}** per person`;
  return [...byCountry].map(([cc, n]) => `${flag(cc)} **${n}**`).join(" · ") + " per person";
}

export interface CountryPrices {
  country: string;
  name: string;
  currency: string;
  /** Zonas de la fecha con más detalle (en un país todas las ciudades tienen la misma tabla). */
  zones: { name: string; price: number }[];
  min: number;
  max: number;
}

/** Precios oficiales agrupados por país (sin fuentes). Lo usan el texto de la ficha y la imagen. */
export function pricesByCountry(entries: { country: string; min: number; max: number; currency: string; zones?: { name: string; price: number }[] }[]): CountryPrices[] {
  const byCountry = new Map<string, typeof entries>();
  for (const e of entries) byCountry.set(e.country, [...(byCountry.get(e.country) ?? []), e]);
  return [...byCountry].map(([cc, ps]) => {
    const zoned = [...ps].filter((p) => p.zones?.length).sort((a, b) => b.zones!.length - a.zones!.length)[0];
    const cur = zoned?.currency ?? ps[0]!.currency;
    const same = ps.filter((p) => p.currency === cur);
    const seen = new Set<string>();
    const zones = (zoned?.zones ?? []).filter((z) => !seen.has(z.name.toLowerCase()) && seen.add(z.name.toLowerCase()));
    return { country: cc, name: countryName(cc), currency: cur, zones, min: Math.min(...same.map((p) => p.min)), max: Math.max(...same.map((p) => p.max)) };
  });
}

/** Mensaje "💶 Precios oficiales": un bloque por país con sus zonas o, si no hay zonas, el rango. */
export function renderPrices(live: Show[], prices: Record<string, PriceInfo>): string | null {
  const rows = pricesByCountry(live.filter((s) => prices[s.sourceId]).map((s) => ({ ...prices[s.sourceId]!, country: s.venue.country })));
  if (!rows.length) return null;
  const parts = rows.map((c) =>
    c.zones.length
      ? [`${flag(c.country)} **${c.name}**`, ...c.zones.map((z) => `• ${z.name} · **${money(z.price, c.currency)}**`)].join("\n")
      : `${flag(c.country)} **${c.name}:** ${c.min === c.max ? `**${money(c.min, c.currency)}**` : `**${money(c.min, c.currency)}** – **${money(c.max, c.currency)}**`}`,
  );
  return ["## 💶 Official prices", ...parts].join("\n\n");
}

/** Cómo entrar en una preventa: programa conocido, enlace propio o registro del artista. Una línea. */
const PRESALE_WORDS = /\b(pre-?\s?sales?|presales?|preventas?|pre-?ventes?|venta de|ventas?|vorverkauf|prevendita|voorverkoop|forsalg|forslag|forsaljning|tickets?|access|acceso)\b/g;
const GENERIC = new Set(["artist", "fan", "fans", "waitlist", "list", "official", "oficial", "exclusive", "early", "seated", "laylo", "the", "de", "del", "la", "el"]);

/** ¿Es una preventa del propio artista? (sin nombre de un recinto, promotora o socio en la etiqueta). */
function artistish(label: string, artist: string): boolean {
  // "U2.com Subscriber Presale: Hype Group": la web del propio artista (sus suscriptores o club de fans).
  const domain = fold(artist).replace(/[^\p{L}\p{N}]+/gu, "");
  if (domain && new RegExp(`(^|[^\\p{L}\\p{N}])${domain}\\.com\\b`, "u").test(fold(label))) return true;
  // Suscriptores de una web que no es un programa conocido (eso se mira antes): la del artista, aunque venga con errata.
  if (/\.com subscribers?\b/.test(fold(label))) return true;
  const own = new Set(fold(artist).split(/[^\p{L}\p{N}]+/u));
  return fold(label)
    .replace(/[®™©]/g, "")
    .replace(PRESALE_WORDS, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t && !own.has(t) && !GENERIC.has(t.replace(/(e|a)$/, "")) && !GENERIC.has(t)).length === 0;
}

function howToJoin(w: SaleWindow, ss: Show[], extras: SheetExtras, artist = ""): string {
  const parts: string[] = [];
  const guide = presaleGuide(w.label, ss[0]?.venue.country);
  if (guide) parts.push(`${guide.how}${guide.url ? ` **[HERE](${guide.url})**` : ""}${guide.apps ? ` · App: [App Store](${guide.apps.ios}) · [Google Play](${guide.apps.android})` : ""}`);
  if (w.url) parts.push(`[presale link](${w.url})`);
  if (!guide && w.kind === "unknown" && !artistish(w.label, artist)) {
    const who = w.label.replace(/[®™©]/g, "").replace(new RegExp(PRESALE_WORDS.source, "gi"), " ").replace(/\s+/g, " ").trim();
    parts.push(`Sign-up or newsletter of **${who}** (venue, promoter or partner)`);
  } else if (!guide && ARTIST_KINDS.has(w.kind)) {
    const cities = new Set(ss.map((s) => fold(s.venue.city)));
    const dates = new Set(ss.map((s) => s.localDate));
    const all = extras.signups ?? [];
    // Un registro con fecha solo vale para esa fecha (Seated tiene uno por concierto); sin fecha, por ciudad.
    const specific = all.filter((l) => (l.localDate ? dates.has(l.localDate) : !!l.city && cities.has(fold(l.city))));
    const generic = all.filter((l) => !l.localDate && !l.city);
    const label = (l: (typeof all)[number]) => `${l.label}${l.city ? ` · ${l.city}` : ""}${l.localDate ? ` ${linkDay(l.localDate)}` : ""}`;
    // Los de su fecha o ciudad y, además, los registros generales del artista (Cobrand, Live Nation…).
    const links = [...specific, ...generic].filter((l, i, a) => a.findIndex((o) => o.url === l.url || label(o) === label(l)) === i).slice(0, 6);
    if (links.length === 1) parts.push(`Sign up **[HERE](${links[0]!.url})**`);
    else if (links.length) parts.push(`Sign up: ${links.map((l) => `[${label(l)}](${l.url})`).join(" · ")}`);
    else if (!w.url) parts.push(`sign-up not found yet${extras.homepage ? ` — check the [official website](${extras.homepage})` : " (Koyrax keeps looking)"}`);
  }
  if (!parts.length) parts.push(REQUIREMENT[w.kind]);
  if (w.kind === "lottery") parts.unshift(LOTTERY);
  // Fan club: datos confirmados del club del artista (data/fanclubs.json) o, si no los hay, el aviso general.
  const club = w.kind === "fanclub" || /subscriber|fan ?club|member|ten club|backstage/i.test(w.label) ? fanClub(artist) : null;
  if (club) parts.push(`💳 **${club.club}**${club.price ? ` (${club.price})` : ""}: ${club.how} **[JOIN](${club.url})**`);
  else if (w.kind === "fanclub") parts.push("💳 Usually a paid membership (≈ €20–70/year) that gives the presale code; higher tiers often get earlier access");
  return parts.join(" · ");
}

/**
 * Recintos con nombre de banco o patrocinador ("Frost Bank Center", "Utah First Credit Union
 * Amphitheatre"): su preventa es la del recinto (boletín), no la de una tarjeta.
 */
const VENUE_WORDS = /\b(center|centre|arena|amphitheat(er|re)|stadium|coliseum|pavilion|hall|theat(er|re)|ballroom|garden|dome|field|park)\b/i;
function venueKind(w: SaleWindow): SaleWindow {
  return (w.kind === "card" || w.kind === "unknown") && VENUE_WORDS.test(w.label) ? { ...w, kind: "venue" } : w;
}

/** Empaqueta cada sección por separado: precios, sign up y ventas nunca comparten mensaje. */
const sections = (...xs: (string | string[] | null)[]) => xs.flatMap((x) => (x === null ? [] : pack(Array.isArray(x) ? x : [x])));

/**
 * Ficha de un artista para su canal (estilo Akari, más limpia). Mensajes separados: cabecera,
 * precios oficiales por país, sign up (cómo entrar en cada preventa) y un bloque por preventa y hora
 * con sus fechas. Solo ventas por llegar; la hora es la marca de Discord (cada uno la ve en su zona).
 */
export function renderArtistSheet(artist: { name: string; tier?: number }, shows: Show[], now: Date, extras: SheetExtras = {}): string[] {
  // Solo las fechas con alguna preventa o venta general por llegar: lo demás ya no es accionable.
  const live = sheetShows(artist.name, shows.map((s) => ({ ...s, url: stripQueueToken(s.url), venue: { ...s.venue, city: s.venue.city.trim() } })), artist.tier)
    .filter((s) => actionableSales(s, now).length > 0)
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
  const esc = artist.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "American Express presents BST Hyde Park - Billie Eilish" → "BST Hyde Park": sin patrocinador ni el artista al final.
  const clean = (n: string) => n.replace(/\s*\|.*$/, "").replace(/^.{2,40}?\s+presents?:?\s+/i, "").replace(new RegExp(`\\s*[-–—:]\\s*${esc}\\s*$`, "i"), "").trim();
  const tour = mostCommon(live.map((s) => clean(s.name) || s.name)) ?? artist.name;
  const title = fold(tour).startsWith(fold(artist.name)) ? tour.slice(artist.name.length).replace(/^\s*[-–—:|]?\s*/, "") || tour : tour;
  // "Evanescence + TBA", "… with special guests": eso no es un título de gira.
  const noThe = (t: string) => fold(t).replace(/^the\s+/, "").trim();
  const noTitle =
    /^[+&,]?\s*(with\s+)?(tba|tbc|special guests?|guests?|support)\.?$/i.test(title.trim()) ||
    // «With Guests Friendly Fires + …», «w/ …», «+ …»: los teloneros no son el título de la gira.
    /^(with|w\/|\+|&|feat\.?|featuring)\s/i.test(title.trim()) ||
    noThe(title) === noThe(artist.name);
  const countries = [...new Map(live.map((s) => [s.venue.country, flag(s.venue.country)])).values()];
  const limit = limitText(live, extras.limits ?? {});
  // Página del artista en cada ticketera, solo si es de verdad la suya (no la del festival en que actúa).
  const artistSlug = fold(artist.name).replace(/[^a-z0-9]+/g, "-");
  const official = [
    ...new Map(live.filter((s) => s.artistUrl && fold(s.artistUrl).includes(artistSlug)).map((s) => [ticketerName(s.artistUrl!), s.artistUrl!])).entries(),
  ];
  const venues = extras.venues ?? {};
  const capacity = (s: Show) => venues[s.venue.tmId]?.capacity ?? null;
  const r = extras.resale;
  const q = encodeURIComponent(artist.name);
  const stars = artist.tier ? ` ${"⭐".repeat(Math.min(3, artist.tier))}` : "";

  // Cabecera con todas las categorías (decisión del propietario, 07-12): lo que no se sabe aún sale como
  // «Not Confirmed Yet». Con estrellas, el título va sin los emojis de Koyrax.
  const NC = "Not Confirmed Yet";
  const drop = ticketDrop(artist.name, shows, now, extras, artist.tier);
  const priced = live.map((s) => extras.prices?.[s.sourceId]).filter((p): p is PriceInfo => !!p);
  const cur = mostCommon(priced.map((p) => p.currency));
  const same = priced.filter((p) => p.currency === cur);
  const pLo = same.length ? Math.min(...same.map((p) => p.min)) : null;
  const pHi = same.length ? Math.max(...same.map((p) => p.max)) : null;
  const caps = live.map(capacity).filter((c): c is number => !!c);
  const cLo = caps.length ? Math.min(...caps) : null;
  const cHi = caps.length ? Math.max(...caps) : null;
  const titleText = noTitle || fold(title) === fold(artist.name) ? artist.name : `${artist.name} — ${title}`;
  const head = [
    stars ? `# ${titleText}${stars}` : `# ${KOYRAX.title} ${titleText} ${KOYRAX.title}`,
    `${countries.join(" ")} · ${live.length} ${live.length === 1 ? "date" : "dates"}`,
    "",
    `**${drop.isGeneral ? "General Sale" : "First Sale"}:** ${drop.dropAt ? `<t:${Math.floor(Date.parse(drop.dropAt) / 1000)}:f>` : NC}`,
    `**Ticket Limit:** ${limit ?? NC}`,
    `**Risk:** ${riskDot(drop.risk)} ${drop.risk} / 5`,
    `**Difficulty To Get Tickets:** ${r?.difficulty ? DIFFICULTY[r.difficulty] : NC}`,
    `**Prices:** ${pLo != null && cur ? (pLo === pHi ? money(pLo, cur) : `${money(pLo, cur)} – ${money(pHi!, cur)}`) : NC}`,
    `**Capacity:** ${cLo ? (cLo === cHi ? num(cLo) : `${num(cLo)} – ${num(cHi!)}`) : NC}`,
    `**Estimated Resale:** ${r ? `${times(r.low)}–${times(r.high)} face value` : NC}`,
    `**Resale:** [Viagogo](https://www.viagogo.com/secure/search?q=${q}) · [StubHub](https://www.stubhub.com/secure/search?q=${q}) · [Vivid Seats](https://www.vividseats.com/search?searchTerm=${q})`,
    ...(official.length || extras.homepage || extras.ticketers?.length
      ? ["", "**Official Links**", [...(extras.homepage ? [`[Official website](${extras.homepage})`] : []), ...official.map(([n, u]) => `[${n}](${u})`), ...(extras.ticketers ?? []).map((t) => `[${t.name}](${t.url})`)].join(" · ")]
      : []),
  ].join("\n");

  const dateLine = (s: Show) => {
    const cap = capacity(s);
    return `${flag(s.venue.country)} [${s.venue.city} · ${showDay(s.localDate)}](${s.url}) · ${s.venue.name}${cap ? ` (${num(cap)})` : ""}`;
  };

  // Una sola entrada por preventa (decisión del propietario, 2026-11-09: nada repetido). La misma preventa
  // a otra hora (otra zona horaria, otro país) va dentro de su bloque, con su hora y sus fechas. Las
  // etiquetas que solo cambian en ®/™ o espacios son la misma preventa.
  const labelKey = (l: string) => {
    const k = fold(l)
      .replace(/[®™©]/g, "")
      .replace(PRESALE_WORDS, " ")
      .replace(/\bartist[ae]?s?\b/g, "artist")
      .replace(/\btm\b/g, "ticketmaster")
      .replace(/\boffical\b/g, "official")
      .replace(/\b[a-z0-9]+\.com\b/g, "site")
      .replace(/\b(the|subscribers?)\b/g, " ")
      .replace(/\bbillets? preferentiels?\b/g, "preferred")
      .replace(/\bsieges preferentiels?\b/g, "preferred seating")
      .replace(/[^\p{L}\p{N}&+]+/gu, " ")
      .trim()
      .split(" ")
      .sort()
      .join(" ");
    return k || fold(l).replace(/\s+/g, " ").trim();
  };
  // Etiqueta a mostrar: la que dice "Presale" sin palabras de otro idioma; a igualdad, la más completa.
  const display = (a: string, b: string) => {
    const score = (x: string) => (/presale/i.test(x) && !/pr[ée]vente|preventa|venta|forsalg|forslag|vorverkauf|billets?|pr[ée]f[ée]rentiel/i.test(x) ? 0 : 1) + (/pr[ée]vente|preventa|venta|forsalg|forslag|vorverkauf|billets?|pr[ée]f[ée]rentiel/i.test(x) ? 1 : 0);
    return (score(a) - score(b) || b.length - a.length) <= 0 ? a : b;
  };
  const groups = new Map<string, { w: SaleWindow; shows: Show[]; times: Map<string, Show[]> }>();
  for (const s of live) {
    for (const w of actionableSales(s, now).map(venueKind)) {
      const k = labelKey(w.label);
      const g = groups.get(k) ?? { w, shows: [], times: new Map<string, Show[]>() };
      // La ventana de referencia es la primera en salir (y conserva un enlace de preventa si alguna lo trae).
      if (w.startsAt && (!g.w.startsAt || w.startsAt < g.w.startsAt)) g.w = { ...w, url: w.url ?? g.w.url, label: display(g.w.label, w.label) };
      else g.w = { ...g.w, url: g.w.url ?? w.url, label: display(g.w.label, w.label) };
      if (!g.shows.includes(s)) g.shows.push(s);
      const t = w.startsAt ?? "";
      const at = g.times.get(t) ?? [];
      if (!at.includes(s)) at.push(s);
      g.times.set(t, at);
      groups.set(k, g);
    }
  }
  const ordered = [...groups.values()].sort(
    (a, b) => (a.w.startsAt ?? "9999").localeCompare(b.w.startsAt ?? "9999") || a.w.orderRank - b.w.orderRank,
  );

  // Sign up: una línea por preventa (no la venta general), con todas sus fechas para elegir el registro.
  const byLabel = new Map<string, { w: SaleWindow; shows: Show[] }>();
  for (const { w, shows: ss } of ordered) {
    if (w.kind === "general" || w.kind === "official_resale") continue;
    const k = labelKey(w.label);
    const g = byLabel.get(k) ?? { w, shows: [] };
    for (const s of ss) if (!g.shows.includes(s)) g.shows.push(s);
    if (!g.w.url && w.url) g.w = w;
    byLabel.set(k, g);
  }
  // Las preventas sin registro localizado van juntas en una línea (no la misma frase repetida).
  // «Live Nation & SiriusXM Presale» cuando ya hay una línea para cada una: sobra (decisión del propietario, 07-12).
  const keys = new Set(byLabel.keys());
  for (const [k, { w }] of byLabel) {
    const parts = w.label.replace(PRESALE_WORDS, " ").split(/\s*(?:&|\band\b|\/|\+|,)\s*/i).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.every((x) => [...keys].some((o) => o !== k && o === labelKey(`${x} Presale`)))) byLabel.delete(k);
  }
  const joins = [...byLabel.values()].map(({ w, shows: ss }) => ({ w, how: howToJoin(w, ss, extras, artist.name) }));
  const missing = joins.filter((j) => j.how.startsWith("sign-up not found yet"));
  const found = joins.filter((j) => !missing.includes(j));
  // Registros encontrados que no han ido a ninguna preventa (p. ej. solo hay preventas de tarjeta): no se pierden.
  const used = joins.map((j) => j.how).join(" ");
  const liveDates = new Set(live.map((s) => s.localDate));
  const liveCities = new Set(live.map((s) => fold(s.venue.city)));
  const others = (extras.signups ?? [])
    .filter((l) => !used.includes(l.url) && (l.localDate ? liveDates.has(l.localDate) : !l.city || liveCities.has(fold(l.city))))
    .filter((l, i, a) => a.findIndex((o) => o.url === l.url) === i)
    .slice(0, 6);
  const otherLine = others.length
    ? [`**Other open sign-ups:** ${others.map((l) => `[${l.label}${l.city ? ` · ${l.city}` : ""}${l.localDate ? ` ${linkDay(l.localDate)}` : ""}](${l.url})`).join(" · ")}`]
    : [];
  const signup = byLabel.size
    ? [
        "## 📝 Sign up · how to get into each presale",
        ...found.map(({ w, how }) => `**${w.label}** → ${how}`),
        ...(missing.length === 1
          ? [`**${missing[0]!.w.label}** → ${missing[0]!.how}`]
          : missing.length
            ? [`**${missing.map((j) => j.w.label).join("** · **")}** → ${missing[0]!.how.replace("sign-up not found yet", "sign-ups not found yet")}`]
            : []),
        ...otherLine,
      ].join("\n")
    : null;

  // Giras largas (típicas de EE. UU.): las fechas con enlace y recinto van una sola vez en su propio
  // mensaje y cada venta las cita en corto (ciudad y día, por país); si no, la ficha serían 10+ mensajes.
  const compact = live.length > COMPACT_FROM;
  const shortDates = (ss: Show[]) =>
    [...new Set(ss.map((s) => s.venue.country))]
      .map((cc) => `${flag(cc)} ${ss.filter((s) => s.venue.country === cc).map((s) => `${s.venue.city} ${linkDay(s.localDate)}`).join(" · ")}`)
      .join("\n");
  const datesMsg = compact ? [`## 📍 Dates (${live.length})`, ...live.map(dateLine)].join("\n") : null;
  // Cómo se entra en cada venta: las preventas de fan club, artista o registro van por un enlace único
  // que llega por email/SMS (la página del evento no sirve); las de tarjeta, operadora o promotora se
  // abren en la página del evento con el código; la venta general, en la página del evento.
  const plainLine = (s: Show) => {
    const cap = capacity(s);
    return `${flag(s.venue.country)} ${s.venue.city} · ${showDay(s.localDate)} · ${s.venue.name}${cap ? ` (${num(cap)})` : ""}`;
  };
  // Un acceso del correo sin tipo claro (p. ej. "Bewitched presale" por Laylo) va a la primera preventa con
  // enlace único que no tenga el suyo.
  const isUnique = (w: SaleWindow) =>
    (UNIQUE_LINK.has(w.kind) && (w.kind !== "unknown" || artistish(w.label, artist.name))) || /reserved by spotify|verified fan|invite/i.test(w.label);
  const loose = (extras.access ?? []).filter((a) => a.kind === "unknown" && !ordered.some(({ w }) => accessFor(w, [a])));
  const looseFor = ordered.find(({ w }) => isUnique(w) && !accessFor(w, extras.access ?? []))?.w;
  const blocks = ordered.map(({ w, shows: ss, times }) => {
    const whenOf = (t: string) => (t ? `🕙 ${ts(t)}` : "📅 Date and time TBA");
    const unique = isUnique(w);
    // Lo que ha llegado al correo del propietario (un código y un enlace como mucho por preventa).
    const mine = accessFor(w, extras.access ?? []) ?? (w === looseFor ? (loose[0] ?? null) : null);
    const own = mine ? [`🔐 **Your access** (from your inbox):${mine.url ? ` **[HERE](${mine.url})**` : ""}${mine.url && mine.code ? " ·" : ""}${mine.code ? ` code \`${mine.code}\`` : ""}`] : [];
    // Solo la hora y las fechas (decisión del propietario, 07-12): cómo se entra ya está en Sign up. Se
    // mantiene el acceso propio que llegue al correo y el enlace directo de la preventa si lo hay.
    const how = w.kind === "general" ? [] : [...(w.url && !mine?.url ? [`[Presale link](${w.url})`] : []), ...own];
    // Sin tu enlace único, el enlace general de cada fecha (decisión del propietario, 2026-11-09).
    const datesOf = (list: Show[]) => (compact ? [shortDates(list)] : list.map(unique && mine?.url ? plainLine : dateLine));
    const slots = [...times.entries()].sort(([a], [b]) => (a || "9999").localeCompare(b || "9999"));
    // Solo el momento de salida (decisión del propietario: nunca "hasta"). Con varias horas, cada una con sus fechas.
    const body =
      slots.length === 1
        ? [whenOf(slots[0]![0]), ...how, ...datesOf(slots[0]![1])]
        : [...how, ...slots.flatMap(([t, list]) => [whenOf(t), ...datesOf(list)])];
    return [`## 🎟️ ${w.kind === "general" ? "General Sale" : w.label}`, ...body].join("\n");
  });
  return sections(head, renderPrices(live, extras.prices ?? {}), signup, datesMsg, [...blocks, `-# Updated <t:${Math.floor(now.getTime() / 1000)}:R> · Koyrax`]);
}

/** Lo que necesita el canal y la tarjeta de Koyrax de un artista: riesgo y momento del drop. */
export interface TicketDrop {
  risk: number;
  /** Venta general por llegar (o, si no hay, la primera venta por llegar). */
  dropAt: string | null;
  isGeneral: boolean;
}

/** Drop de un artista: la venta general por llegar más próxima o, sin ella, la primera venta. */
export function ticketDrop(artistName: string, shows: Show[], now: Date, extras: SheetExtras = {}, tier?: number): TicketDrop {
  const live = sheetShows(artistName, shows, tier).filter((s) => actionableSales(s, now).length > 0);
  const sales = live.flatMap((s) => actionableSales(s, now)).filter((w) => w.startsAt && Date.parse(w.startsAt) > now.getTime());
  const first = (ws: SaleWindow[]) => ws.map((w) => w.startsAt!).sort()[0] ?? null;
  const general = first(sales.filter((w) => w.kind === "general"));
  const r = extras.resale;
  return { risk: riskFromMultiplier(r?.low, r?.high), dropAt: general ?? first(sales), isGeneral: !!general };
}

const EN_NUM = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const enMoney = (n: number, cur: string) => {
  const sym = { EUR: "€", GBP: "£", USD: "$" }[cur];
  const v = Number.isInteger(n) ? EN_NUM(n) : n.toFixed(2);
  return sym ? `${sym}${v}` : `${v} ${cur}`;
};

/**
 * Tarjeta de Koyrax (embed) de un artista: General Sale con hora de Discord, Ticket Limit, Risk, precios,
 * Resell, Capacity y RESELL LINKS. Es el primer mensaje de su canal y lo que sale en Releases.
 */
export function renderTicketCard(artist: { name: string; tier?: number }, shows: Show[], now: Date, extras: SheetExtras = {}, channelId?: string | null): KoyraxEmbed {
  const live = sheetShows(artist.name, shows, artist.tier).filter((s) => actionableSales(s, now).length > 0);
  const drop = ticketDrop(artist.name, shows, now, extras, artist.tier);
  const lim = limitText(live, extras.limits ?? {});
  const limit = lim ? lim.replace(/\*\*/g, "").replace(/ por persona$/, " per person") : null;
  const priced = live.map((s) => extras.prices?.[s.sourceId]).filter((p): p is PriceInfo => !!p);
  const cur = mostCommon(priced.map((p) => p.currency));
  const same = priced.filter((p) => p.currency === cur);
  const lo = same.length ? Math.min(...same.map((p) => p.min)) : null;
  const hi = same.length ? Math.max(...same.map((p) => p.max)) : null;
  const caps = live.map((s) => extras.venues?.[s.venue.tmId]?.capacity).filter((c): c is number => !!c);
  const capLo = caps.length ? Math.min(...caps) : null;
  const capHi = caps.length ? Math.max(...caps) : null;
  const r = extras.resale;
  const q = encodeURIComponent(artist.name);
  const b = KOYRAX.bullet;
  const countries = [...new Set(live.map((s) => flag(s.venue.country)))].join(" ");
  const lines = [
    drop.dropAt
      ? `${KOYRAX.sale} **${drop.isGeneral ? "General Sale" : "First Presale"}: <t:${Math.floor(Date.parse(drop.dropAt) / 1000)}:f>**`
      : `${KOYRAX.sale} **General Sale: TBA**`,
    "",
    `${b} **Dates:** ${live.length} ${countries}`,
    `${b} **Ticket Limit:** ${limit ?? "TBA"}`,
    `${b} **Risk:** ${drop.risk} / 5`,
    ...(lo != null && cur ? [`${b} **Prices:** ${lo === hi ? enMoney(lo, cur) : `${enMoney(lo, cur)} - ${enMoney(hi!, cur)}`}`] : []),
    ...(r ? [`${b} **Resell Prices:** ${multiplier(r.low, r.high)}`] : []),
    ...(capLo ? [`${b} **Capacity:** ${capLo === capHi ? EN_NUM(capLo) : `${EN_NUM(capLo)} - ${EN_NUM(capHi!)}`}`] : []),
    "",
    `${KOYRAX.links} **RESELL LINKS**`,
    `[Viagogo](https://www.viagogo.com/secure/search?q=${q}) · [StubHub](https://www.stubhub.com/secure/search?q=${q}) · [Vivid Seats](https://www.vividseats.com/search?searchTerm=${q})`,
  ];
  return koyraxCard(artist.name, lines, { channelId });
}
