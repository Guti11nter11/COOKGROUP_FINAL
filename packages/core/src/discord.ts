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

type ChannelSpec = { name: string; kind: "text" | "announcement" | "forum"; topic: string };

/**
 * Estructura del servidor en el formato de Koyrax (en inglés). En el código cada canal se llama por su
 * clave interna (`preventas`, `estado`…); en Discord lleva su nombre de Koyrax (`CHANNEL_NAME`). Las
 * fichas son un canal por artista `🟢「DD-MM」Name` en 🎟️ TICKETS EU / 🎫 TICKETS US - ASIA / ⚽ TICKETS
 * SPORTS y pasan a 📁 ARCHIVED TICKETS cuando ya no queda ninguna venta por llegar.
 */
export const LAYOUT: { name: string; channels: (ChannelSpec & { key: string })[] }[] = [
  { name: "📌 START", channels: [
    { key: "bienvenida", name: "welcome", kind: "text", topic: "What Koyrax is and how to use it" },
    { key: "estado", name: "status", kind: "text", topic: "Radar health (automatic)" },
  ] },
  { name: "📅 CALENDAR", channels: [
    { key: "daily-release", name: "daily-release", kind: "announcement", topic: "Daily summary at 21:00 (Madrid)" },
    { key: "esta-semana", name: "this-week", kind: "text", topic: "Sales in the next 7 days" },
    { key: "recordatorios", name: "reminders", kind: "text", topic: "Reminders T-24 h, T-1 h, T-10 min" },
  ] },
  { name: "📣 TICKET ENTRIES", channels: [
    { key: "nuevas-giras", name: "releases-tickets", kind: "text", topic: "New tours and dates of followed artists, with their Koyrax card" },
    { key: "fechas-extra", name: "extra-dates", kind: "text", topic: "Dates added to tours already announced" },
    { key: "preventas", name: "presales", kind: "text", topic: "Presales and general sales, with Discord time" },
    { key: "registros-abiertos", name: "upcoming-tickets", kind: "text", topic: "Sign-up links before the drop, with closing date" },
  ] },
  { name: "🎟️ TICKETS EU", channels: [] },
  { name: "📰 NEWS", channels: [
    { key: "noticias", name: "news", kind: "text", topic: "Confirmed news" },
    { key: "rumores", name: "rumors", kind: "text", topic: "Rumours with their certainty" },
  ] },
  { name: "⚽ TICKETS SPORTS", channels: [
    { key: "nfl", name: "nfl", kind: "text", topic: "NFL (international games in Europe)" },
    { key: "f1", name: "f1", kind: "text", topic: "Formula 1" },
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
  "📌 INICIO": "📌 START",
  "📅 CALENDARIO": "📅 CALENDAR",
  "🚨 ALERTAS": "📣 TICKET ENTRIES",
  "🎤 GIRAS": "🎟️ TICKETS EU",
  "📰 NOTICIAS": "📰 NEWS",
  "🏟️ DEPORTES": "⚽ TICKETS SPORTS",
  "📦 ARCHIVO": "📁 ARCHIVED TICKETS",
};

/** Clave interna de un canal → su nombre en Discord. */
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
  | { op: "create_category"; name: string }
  | { op: "create_channel"; name: string; type: 0 | 5 | 15; parent: string; topic: string };

/**
 * Operaciones para completar el layout: primero renombra lo de GIRA a Koyrax (categorías y canales con su
 * clave antigua), luego crea lo que falte. Idempotente; nunca borra.
 */
export function planGuildLayout(existing: ExistingChannel[], hasCommunity: boolean): LayoutOp[] {
  const ops: LayoutOp[] = [];
  const now = existing.map((c) => ({ ...c }));
  for (const c of now) {
    if (c.type !== CATEGORY) continue;
    const to = renamedCategory(c.name);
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
      const old = catId !== null && ch.key !== ch.name ? inCat.find((c) => c.name === ch.key) : undefined;
      if (old) {
        ops.push({ op: "rename", id: old.id, name: ch.name, topic: ch.topic });
        old.name = ch.name;
        continue;
      }
      const type = !hasCommunity ? TEXT : ch.kind === "forum" ? FORUM : ch.kind === "announcement" ? ANNOUNCEMENT : TEXT;
      ops.push({ op: "create_channel", name: ch.name, type, parent: cat.name, topic: ch.topic });
    }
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
  { name: "proximas", description: "Próximas preventas y ventas (hora de Madrid)" },
  { name: "gira", description: "Ir al canal de un artista", options: [{ type: 3, name: "artista", description: "Nombre", required: true }] },
  { name: "seguir", description: "Seguir a un artista o evento (⭐⭐⭐)", options: [{ type: 3, name: "artista", description: "Nombre en Ticketmaster", required: true }] },
  { name: "dejar", description: "Dejar de seguir a un artista", options: [{ type: 3, name: "artista", description: "Nombre", required: true }] },
  {
    name: "registro",
    description: "Añadir a mano el enlace de registro de una preventa (sale en su ficha al momento)",
    options: [
      { type: 3, name: "artista", description: "Nombre del artista", required: true },
      { type: 3, name: "url", description: "Enlace de registro (https://…)", required: true },
      { type: 3, name: "texto", description: "Qué es (p. ej. Artist presale, tienda oficial)", required: false },
    ],
  },
  {
    name: "livenation",
    description: "Seguir las preventas de una página de evento de Live Nation (y del resto de fechas de su gira)",
    options: [{ type: 3, name: "url", description: "Enlace de la página del evento (livenation.es/event/…-edp…)", required: true }],
  },
  { name: "gmail", description: "Conectar tu Gmail (solo lectura) para poner tus códigos y enlaces de preventa en las fichas", default_member_permissions: "8" },
];
