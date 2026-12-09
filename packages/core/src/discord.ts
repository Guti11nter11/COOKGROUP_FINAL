import type { Alert } from "./changes";
import type { Topic } from "./feed";
import { decideDelivery, type AlertKind } from "./quiet";
import type { Show } from "./ticketmaster";
import { formatDateIn, formatHHmm, formatMadridDate, formatTriple, MADRID } from "./time";

/** Tipos de canal de Discord usados. */
export const TEXT = 0;
export const ANNOUNCEMENT = 5;
export const FORUM = 15;
const CATEGORY = 4;

type ChannelSpec = { name: string; kind: "text" | "announcement" | "forum"; topic: string; /** Solo lo ve el propietario. */ private?: boolean };

/**
 * Estructura del servidor en el formato de Koyrax (en inglés). En el código cada canal se llama por su
 * clave interna (`preventas`, `estado`…); en Discord lleva su nombre de Koyrax (`CHANNEL_NAME`). Las
 * fichas son un canal por artista `🟢「DD-MM」Name` en 🎟️ TICKETS EU / 🎫 TICKETS US - ASIA / ⚽ TICKETS
 * SPORTS y pasan a 📁 ARCHIVED TICKETS cuando ya no queda ninguna venta por llegar.
 */
export const LAYOUT: { name: string; channels: (ChannelSpec & { key: string })[] }[] = [
  { name: "🔒 OWNER", channels: [
    { key: "registros-propietario", name: "🔐-sign-ups", kind: "text", topic: "Sign-ups to do for the 🟢 presales (only the owner sees this)", private: true },
  ] },
  { name: "📅 CALENDAR", channels: [
    { key: "daily-release", name: "daily-release", kind: "announcement", topic: "Daily summary at 21:00 (Madrid)" },
    { key: "esta-semana", name: "this-week", kind: "text", topic: "Sales in the next 7 days" },
    { key: "recordatorios", name: "reminders", kind: "text", topic: "Reminders T-24 h, T-1 h, T-10 min" },
  ] },
  { name: "📣 TICKET ENTRIES", channels: [
    { key: "fechas-extra", name: "extra-dates", kind: "text", topic: "Dates added to tours already announced" },
  ] },
  { name: "🎟️ TICKETS EU", channels: [] },
  { name: "👟 SNEAKERS", channels: [
    { key: "releases-sneakers", name: "releases-sneakers", kind: "text", topic: "Profitable sneaker drops (collabs, resale ≥ 1.3×): date, SKU, risk, price, resale, StockX/GOAT" },
  ] },
  { name: "🎮 LUCKY COLLECTIBLES", channels: [
    { key: "releases-collectibles", name: "releases-collectibles", kind: "text", topic: "Pokémon TCG, Pop Mart, KAWS, Hot Wheels RLC, Funko exclusives: date, risk, retail, resale, buy limit, drop links" },
  ] },
  { name: "⚽ TICKETS FOOTBALL", channels: [
    { key: "futbol", name: "football", kind: "text", topic: "Football" },
    { key: "tenis", name: "tennis", kind: "text", topic: "Tennis" },
    { key: "otros-deportes", name: "other-sports", kind: "text", topic: "UFC, boxing, darts, Euroleague, LoL…" },
  ] },
  { name: "📁 ARCHIVED TICKETS", channels: [
    { key: "archivo", name: "archive", kind: "text", topic: "Summary of each tour once its last sale has passed" },
  ] },
];

/** Categorías de antes (GIRA, en español) → las de Koyrax. Se renombran en su sitio (con sus canales). */
export const CATEGORY_RENAMES: Record<string, string> = {
  "📅 CALENDARIO": "📅 CALENDAR",
  "🚨 ALERTAS": "📣 TICKET ENTRIES",
  "🎤 GIRAS": "🎟️ TICKETS EU",
  "🏟️ DEPORTES": "⚽ TICKETS FOOTBALL",
  "📦 ARCHIVO": "📁 ARCHIVED TICKETS",
};

/** Clave interna de un canal → su nombre en Discord. */
/**
 * Canales que ya no existen en Koyrax (decisión del propietario, 07-12): se borran del servidor, con su
 * nombre nuevo o el antiguo, y también las categorías que queden vacías.
 */
export const REMOVED_CHANNELS = new Set([
  "general", "welcome", "bienvenida", "status", "estado", "news", "noticias", "rumors", "rumores", "presales", "preventas",
  "upcoming-tickets", "registros-abiertos", "releases-tickets", "nuevas-giras", "nfl", "f1", "fichas",
]);
export const REMOVED_CATEGORIES = new Set(["📌 START", "📌 INICIO", "📰 NEWS", "📰 NOTICIAS"]);

export const CHANNEL_NAME: Record<string, string> = Object.fromEntries(LAYOUT.flatMap((c) => c.channels.map((ch) => [ch.key, ch.name])));

/** Nombre de categoría de antes ("🎤 GIRAS 2") → el de Koyrax ("🎟️ TICKETS EU 2"), o null. */
export function renamedCategory(name: string): string | null {
  for (const [old, now] of Object.entries(CATEGORY_RENAMES)) {
    if (name === old) return now;
    if (name.startsWith(`${old} `) && /^\d+$/.test(name.slice(old.length + 1))) return `${now}${name.slice(old.length)}`;
  }
  return null;
}

export interface ExistingChannel {
  id: string;
  name: string;
  type: number;
  parent_id: string | null;
}

export type LayoutOp =
  | { op: "rename"; id: string; name: string; topic?: string }
  | { op: "delete"; id: string; name: string }
  | { op: "create_category"; name: string }
  | { op: "create_channel"; name: string; type: 0 | 5 | 15; parent: string; topic: string; private?: boolean };

/**
 * Operaciones para completar el layout: primero renombra lo de GIRA a Koyrax (categorías y canales con su
 * clave antigua), luego crea lo que falte. Idempotente; nunca borra.
 */
export const TEST_GUILD = "1568641743853715516";

/**
 * `destructive` (renombrar y borrar) solo en el servidor de pruebas: en el de la comunidad el montaje
 * únicamente crea lo que falta y nunca toca canales que no son del bot (decisión del propietario).
 */
export function planGuildLayout(existing: ExistingChannel[], hasCommunity: boolean, destructive = true): LayoutOp[] {
  const ops: LayoutOp[] = [];
  const now = existing.map((c) => ({ ...c }));
  for (const c of now) {
    if (c.type !== CATEGORY) continue;
    const to = destructive ? renamedCategory(c.name) : null;
    if (to && !now.some((x) => x.type === CATEGORY && x.name === to)) {
      ops.push({ op: "rename", id: c.id, name: to });
      c.name = to;
    }
  }
  for (const cat of LAYOUT) {
    const catId = now.find((c) => c.type === CATEGORY && c.name === cat.name)?.id ?? null;
    if (!catId) ops.push({ op: "create_category", name: cat.name });
    for (const ch of cat.channels) {
      const inCat = now.filter((c) => c.parent_id === catId && c.type !== CATEGORY);
      if (catId !== null && inCat.some((c) => c.name === ch.name)) continue;
      const old = destructive && catId !== null && ch.key !== ch.name ? inCat.find((c) => c.name === ch.key) : undefined;
      if (old) {
        ops.push({ op: "rename", id: old.id, name: ch.name, topic: ch.topic });
        old.name = ch.name;
        continue;
      }
      const type = !hasCommunity ? TEXT : ch.kind === "forum" ? FORUM : ch.kind === "announcement" ? ANNOUNCEMENT : TEXT;
      ops.push({ op: "create_channel", name: ch.name, type, parent: cat.name, topic: ch.topic, ...(ch.private ? { private: true } : {}) });
    }
  }
  if (!destructive) return ops;
  // Borrados: canales retirados y, después, sus categorías si se quedan vacías.
  const gone = new Set<string>();
  for (const c of now) {
    if (c.type !== CATEGORY && REMOVED_CHANNELS.has(c.name)) {
      ops.push({ op: "delete", id: c.id, name: c.name });
      gone.add(c.id);
    }
  }
  for (const c of now) {
    if (c.type === CATEGORY && REMOVED_CATEGORIES.has(c.name) && now.every((x) => x.parent_id !== c.id || gone.has(x.id))) ops.push({ op: "delete", id: c.id, name: c.name });
  }
  return ops;
}

export type AlertChannel = "nuevas-giras" | "fechas-extra" | "preventas" | "nfl" | "futbol" | "f1" | "tenis" | "otros-deportes";

const SPORT_CHANNEL: Partial<Record<Topic, AlertChannel>> = {
  nfl: "nfl", football: "futbol", f1: "f1", tennis: "tenis", other_sport: "otros-deportes",
};

/** Canal de un aviso: el deporte va a su canal; la música, por tipo de aviso. */
export function channelFor(kind: AlertKind, topic: Topic = "music"): AlertChannel {
  const sport = SPORT_CHANNEL[topic];
  if (sport) return sport;
  if (kind === "extra_date") return "fechas-extra";
  if (kind === "new_event" || kind === "status_changed") return "nuevas-giras";
  return "preventas";
}

const TITLES: Record<AlertKind, string> = {
  new_event: "🆕 Fecha nueva",
  extra_date: "➕ Fecha extra",
  status_changed: "⚠️ Cambio de estado",
  sale_added: "🎟️ Nueva venta",
  sale_changed: "🕒 Cambia la hora de venta",
  sale_soon: "⏰ Venta a punto de empezar",
  waiting_room: "🚪 Sala de espera abierta",
};
const COLORS: Record<AlertKind, number> = {
  new_event: 0x2e46e6,
  extra_date: 0xb86a00,
  status_changed: 0xb3261e,
  sale_added: 0x187a4a,
  sale_changed: 0xb86a00,
  sale_soon: 0xb3261e,
  waiting_room: 0xb3261e,
};
const STATUS_ES: Record<string, string> = {
  onsale: "a la venta", offsale: "sin venta", cancelled: "cancelado", postponed: "aplazado", rescheduled: "nueva fecha",
};

function saleLine(label: string, startsAt: string | null, tz: string | null): string {
  if (!startsAt) return `• **${label}**: hora por confirmar`;
  const t = formatTriple(startsAt, tz);
  const local = t.local ? ` · local ${t.local}` : "";
  return `• **${label}**: ${formatMadridDate(startsAt)} — Madrid ${t.madrid} · Londres ${t.london}${local} (<t:${Date.parse(startsAt) / 1000}:F>)`;
}

/** Fecha del concierto: hora local del recinto (etiquetada si no es Madrid) y su equivalencia en Madrid. */
function showWhen(s: Show): string {
  if (!s.startsAt) return `${s.localDate} (hora por confirmar)`;
  if (!s.venue.tz || s.venue.tz === MADRID) return formatMadridDate(s.startsAt);
  return `${formatDateIn(s.startsAt, s.venue.tz)} (hora local) · ${formatHHmm(s.startsAt, MADRID)} en Madrid`;
}

/** Mensaje de Discord para un aviso. De noche y sin urgencia va en silencio (flags 4096). */
export function renderAlertMessage(
  a: Alert,
  s: Show,
  nowUtc: Date,
): { content: string; embeds: object[]; flags?: 4096 } {
  const when = showWhen(s);
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (a.kind === "status_changed") {
    fields.push({ name: "Estado", value: `${STATUS_ES[a.detail.before ?? ""] ?? a.detail.before} → **${STATUS_ES[a.detail.after ?? ""] ?? a.detail.after}**` });
  }
  if (a.kind === "sale_changed") {
    fields.push({ name: a.detail.label ?? "Venta", value: `Antes ${a.detail.before} → ahora **${a.detail.after}** (Madrid)` });
  }
  if (s.sales.length) {
    fields.push({
      name: "Ventas en orden (hora de Madrid · Londres)",
      value: s.sales.map((w) => saleLine(w.label, w.startsAt, s.venue.tz)).join("\n").slice(0, 1024),
    });
  }
  if (s.ticketLimit) fields.push({ name: "Límite de entradas", value: s.ticketLimit.slice(0, 1024) });
  fields.push({ name: "Entradas (oficial)", value: s.url || "—" });

  const embed = {
    title: `${TITLES[a.kind]} · ${a.artistName}`.slice(0, 256),
    url: s.url || undefined,
    description: `**${s.name}**\n${s.venue.name}, ${s.venue.city} (${s.venue.country}) · ${when}`.slice(0, 4096),
    color: COLORS[a.kind],
    fields,
    footer: { text: `Koyrax · Ticketmaster · ${"⭐".repeat(a.tier)}` },
  };
  const silent = decideDelivery(a, nowUtc) === "silent";
  return { content: "", embeds: [embed], ...(silent ? { flags: 4096 as const } : {}) };
}

/** Definición de los comandos (la registra el trabajo de montaje de Discord). */
export const DISCORD_COMMANDS = [
  { name: "upcoming", description: "Upcoming presales and sales (Madrid time)" },
  { name: "tour", description: "Go to an artist channel", options: [{ type: 3, name: "artist", description: "Name", required: true }] },
  { name: "follow", description: "Follow an artist or event (⭐⭐⭐)", options: [{ type: 3, name: "artist", description: "Name on Ticketmaster", required: true }] },
  { name: "unfollow", description: "Stop following an artist", options: [{ type: 3, name: "artist", description: "Name", required: true }] },
  {
    name: "signup",
    description: "Add a presale sign-up link by hand (shows in its channel right away)",
    options: [
      { type: 3, name: "artist", description: "Artist name", required: true },
      { type: 3, name: "url", description: "Sign-up link (https://…)", required: true },
      { type: 3, name: "text", description: "What it is (e.g. Artist presale, official store)", required: false },
    ],
  },
  {
    name: "livenation",
    description: "Follow the presales of a Live Nation event page (and the rest of the tour dates)",
    options: [{ type: 3, name: "url", description: "Event page link (livenation.es/event/…-edp…)", required: true }],
  },
  { name: "gmail", description: "Connect your Gmail (read-only) to put your presale codes and links in the channels", default_member_permissions: "8" },
  {
    name: "assistant",
    description: "Community assistant: on, shadow (drafts to the owner), off or status (owner only)",
    default_member_permissions: "8",
    options: [{ type: 3, name: "mode", description: "on / shadow / off / status", required: true, choices: ["on", "shadow", "off", "status"].map((v) => ({ name: v, value: v })) }],
  },
];
