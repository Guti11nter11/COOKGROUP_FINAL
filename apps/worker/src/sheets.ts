import { attachExtraSales } from "./livenation";
import { loadAccess } from "./inbox";
import {
  actionableSales,
  CHANNEL_NAME,
  koyraxChannelName,
  renamedCategory,
  TEST_GUILD,
  renderTicketCard,
  ticketDrop,
  regionOf,
  type Region,
  decideDelivery,
  flag,
  formatHHmm,
  isQuietTime,
  isSheetActive,
  LAYOUT,
  localDateIn,
  MADRID,
  renderArtistSheet,
  sheetShows,
  type PriceInfo,
  type ResaleInfo,
  type SheetExtras,
  type SignupLink,
  type VenueInfo,
  stableHash,
  topicOf,
  type Alert,
  type Show,
} from "@gira/core";
import { discordFetch, discordUpload } from "./discord-client";
import { pushAll } from "./push";
import type { Env } from "./env";

// Categorías de Koyrax: un canal por artista en TICKETS EU / US - ASIA / SPORTS; al acabar, ARCHIVED.
const GIRAS = "🎟️ TICKETS EU";
const GIRAS_US = "🎫 TICKETS US - ASIA";
const DEPORTES = "⚽ TICKETS FOOTBALL";
const ARCHIVO = "📁 ARCHIVED TICKETS";
const GIRA_CATEGORIES = new Set([...LAYOUT.map((c) => c.name), GIRAS_US]);
/** Primer mensaje de la ficha: la tarjeta de Koyrax (embed), guardada como JSON tras este prefijo. */
export const CARD = "\u0001card:";
/** Asia y Oceanía: rol Tickets ASIA (el resto fuera de Europa, Tickets USA). */
const ASIA = new Set("JP KR CN HK TW SG TH MY ID PH VN IN AU NZ AE SA QA IL".split(" "));

/** Mensaje de la ficha en texto (la tarjeta, como título y descripción) para la PWA y la revisión. */
export function readableMessage(m: string): string {
  if (!m.startsWith(CARD)) return m;
  const e = JSON.parse(m.slice(CARD.length)) as { title: string; description: string };
  return `# ${e.title}\n${e.description}`;
}
const PER_CATEGORY = 50;
/** Discord admite 500 canales por servidor; se deja margen para los temáticos. */
const GUILD_CHANNEL_CAP = 480;
const SPORT_CHANNELS = new Set(["nfl", "futbol", "f1", "tenis", "otros-deportes"]);

type Overwrite = { id: string; type: number; allow: string; deny: string };
type Channel = { id: string; name: string; type: number; parent_id?: string | null; permission_overwrites?: Overwrite[] };

/** Canales del servidor, leídos una vez por ejecución y actualizados localmente. */
export class Guild {
  private list: Channel[] | null = null;
  constructor(private env: Env) {}

  async channels(): Promise<Channel[]> {
    if (!this.list) {
      const res = await discordFetch(this.env, "GET", `/guilds/${this.env.DISCORD_GUILD_ID}/channels`);
      if (!res.ok) throw new Error(`Discord canales HTTP ${res.status}`);
      this.list = (await res.json()) as Channel[];
    }
    return this.list;
  }

  /**
   * Canal temático por su clave (`preventas`): primero con su nombre de Koyrax (`presales`), si no con el
   * de antes; los de las categorías del bot ganan a homónimos de fuera.
   */
  async byName(key: string): Promise<Channel | undefined> {
    const all = await this.channels();
    const giraCats = new Set(all.filter((c) => c.type === 4 && (GIRA_CATEGORIES.has(c.name) || renamedCategory(c.name))).map((c) => c.id));
    for (const name of [CHANNEL_NAME[key] ?? key, key]) {
      const matches = all.filter((c) => c.name === name && (c.type === 0 || c.type === 5));
      const hit = matches.find((c) => giraCats.has(c.parent_id ?? "")) ?? matches[0];
      if (hit) return hit;
    }
    return undefined;
  }

  private roles: { id: string; name: string }[] | null = null;

  /**
   * Menciones de los roles de Koyrax según el país de las fechas: Tickets EU / Tickets USA / Tickets ASIA,
   * o Tickets Football para el deporte. Busca los roles por nombre (sin adornos) en el servidor.
   */
  async roleMentions(countries: string[], sport = false): Promise<string> {
    const want = new Set<string>();
    if (sport) want.add("tickets football");
    else
      for (const cc of countries) want.add(regionOf(cc) === "eu" ? "tickets eu" : ASIA.has(cc) ? "tickets asia" : "tickets usa");
    return (await this.rolesNamed([...want])).map((id) => `<@&${id}>`).join(" ");
  }

  /** Ids de los roles cuyo nombre normalizado contiene cada texto (p. ej. «sneakers»). */
  async rolesNamed(names: string[]): Promise<string[]> {
    if (!this.roles) {
      const res = await discordFetch(this.env, "GET", `/guilds/${this.env.DISCORD_GUILD_ID}/roles`);
      this.roles = res.ok ? ((await res.json()) as { id: string; name: string }[]) : [];
    }
    const norm = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    return names.map((n) => this.roles!.find((r) => norm(r.name).includes(n))?.id).filter((x): x is string => !!x);
  }

  /** Renombra un canal (Discord deja 2 cambios de nombre cada 10 min por canal: solo si cambia). */
  async rename(channelId: string, name: string): Promise<void> {
    const c = (await this.channels()).find((x) => x.id === channelId);
    if (!c || c.name === name) return;
    const res = await discordFetch(this.env, "PATCH", `/channels/${channelId}`, { name });
    if (!res.ok) throw new Error(`Discord renombrar canal HTTP ${res.status}`);
    c.name = name;
  }

  /** Categoría base ("🎤 GIRAS") o la siguiente con hueco ("🎤 GIRAS 2"…), creándola si hace falta. */
  async categoryWithRoom(base: string): Promise<string> {
    const all = await this.channels();
    // Categorías de GIRA («🎤 GIRAS 2») que aún no tienen el nombre de Koyrax: se renombran en su sitio.
    for (const c of all) {
      const to = c.type === 4 && this.env.DISCORD_GUILD_ID === TEST_GUILD ? renamedCategory(c.name) : null;
      if (to && (to === base || to.startsWith(`${base} `)) && !all.some((x) => x.type === 4 && x.name === to))
        await this.rename(c.id, to).catch((e) => console.log(`renombrar categoría: ${String(e)}`));
    }
    const cats = all.filter((c) => c.type === 4 && (c.name === base || c.name.startsWith(`${base} `)));
    for (const c of cats) if (all.filter((x) => x.parent_id === c.id).length < PER_CATEGORY) return c.id;
    const name = cats.length ? `${base} ${cats.length + 1}` : base;
    // En el servidor de la comunidad, una categoría nueva copia quién la ve de 🎟️ TICKETS EU (solo miembros).
    const model = this.env.DISCORD_GUILD_ID === TEST_GUILD ? undefined : all.find((c) => c.type === 4 && c.name === "🎟️ TICKETS EU")?.permission_overwrites;
    const res = await discordFetch(this.env, "POST", `/guilds/${this.env.DISCORD_GUILD_ID}/channels`, { name, type: 4, ...(model ? { permission_overwrites: model } : {}) });
    if (!res.ok) throw new Error(`Discord crear categoría HTTP ${res.status}`);
    const created = (await res.json()) as { id: string };
    all.push({ id: created.id, name, type: 4, parent_id: null });
    return created.id;
  }

  async createText(name: string, parent: string, topic: string): Promise<string> {
    const res = await discordFetch(this.env, "POST", `/guilds/${this.env.DISCORD_GUILD_ID}/channels`, { name, type: 0, parent_id: parent, topic });
    if (!res.ok) throw new Error(`Discord crear canal HTTP ${res.status}`);
    const { id } = (await res.json()) as { id: string };
    (await this.channels()).push({ id, name, type: 0, parent_id: parent });
    return id;
  }

  async count(): Promise<number> {
    return (await this.channels()).length;
  }

  async remove(channelId: string): Promise<void> {
    const res = await discordFetch(this.env, "DELETE", `/channels/${channelId}`);
    if (!res.ok && res.status !== 404) throw new Error(`Discord borrar canal HTTP ${res.status}`);
    this.list = (await this.channels()).filter((c) => c.id !== channelId);
  }

  async move(channelId: string, parent: string): Promise<void> {
    const res = await discordFetch(this.env, "PATCH", `/channels/${channelId}`, { parent_id: parent });
    if (!res.ok) throw new Error(`Discord mover canal HTTP ${res.status}`);
    const c = (await this.channels()).find((x) => x.id === channelId);
    if (c) c.parent_id = parent;
  }
}

interface SheetRow {
  artist_id: string;
  channel_id: string;
  message_ids: string;
  content_hash: string | null;
  status: "active" | "archived";
  tracked_sale: number;
  rendered_json: string | null;
}

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** Aforos, precios y reventa guardados por los trabajos de enriquecimiento. */
async function loadExtras(env: Env, artistId: string, shows: Show[], now: Date): Promise<SheetExtras> {
  const venueIds = [...new Set(shows.map((s) => s.venue.tmId))].slice(0, 90);
  const showIds = shows.map((s) => s.sourceId).slice(0, 90);
  const [v, p, r, sg, hp, lm, tk] = await env.DB.batch([
    env.DB.prepare(`SELECT tm_venue_id, capacity FROM venue_info WHERE capacity IS NOT NULL AND tm_venue_id IN (${placeholders(venueIds.length)})`).bind(...venueIds),
    env.DB.prepare(`SELECT source_id, min, max, currency, source, zones_json FROM show_price WHERE source_id IN (${placeholders(showIds.length)})`).bind(...showIds),
    env.DB.prepare("SELECT json FROM artist_resale WHERE artist_id = ?").bind(artistId),
    // Los añadidos a mano (/registro) van primero: el propietario los ha comprobado.
    env.DB.prepare(
      `SELECT url, label, NULL AS city, NULL AS local_date, 0 AS ord FROM artist_signup_manual WHERE artist_id = ?1
       UNION ALL SELECT url, label, city, local_date, 1 AS ord FROM artist_signup WHERE artist_id = ?1 ORDER BY ord, local_date, url`,
    ).bind(artistId),
    env.DB.prepare("SELECT homepage FROM artist WHERE id = ?").bind(artistId),
    env.DB.prepare("SELECT country, ticket_limit FROM artist_limit WHERE artist_id = ?").bind(artistId),
    env.DB.prepare("SELECT name, url FROM artist_ticketer WHERE artist_id = ? ORDER BY name").bind(artistId),
  ]);
  const ticketers = (tk!.results ?? []) as { name: string; url: string }[];
  const limits: Record<string, number> = {};
  for (const row of (lm!.results ?? []) as { country: string; ticket_limit: number }[]) limits[row.country] = row.ticket_limit;
  const signups: SignupLink[] = ((sg!.results ?? []) as { url: string; label: string; city: string | null; local_date: string | null }[]).map((x) => ({
    url: x.url,
    label: x.label,
    city: x.city,
    localDate: x.local_date,
  }));
  const homepage = ((hp!.results ?? [])[0] as { homepage: string | null } | undefined)?.homepage ?? null;
  const venues: Record<string, VenueInfo> = {};
  for (const row of (v!.results ?? []) as { tm_venue_id: string; capacity: number }[]) venues[row.tm_venue_id] = { capacity: row.capacity };
  const prices: Record<string, PriceInfo> = {};
  for (const row of (p!.results ?? []) as (PriceInfo & { source_id: string; zones_json: string | null })[]) {
    prices[row.source_id] = { min: row.min, max: row.max, currency: row.currency, source: row.source, ...(row.zones_json ? { zones: JSON.parse(row.zones_json) } : {}) };
  }
  const resaleRow = (r!.results ?? [])[0] as { json: string } | undefined;
  const access = await loadAccess(env, artistId, now);
  return { access, venues, prices, signups, homepage, limits, ticketers, resale: resaleRow ? (JSON.parse(resaleRow.json) as ResaleInfo) : null };
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: MADRID, weekday: "short", day: "numeric", month: "short" });
const clean = (s: string) => s.replace(/\./g, "").replace(/,/g, "").replace(/\s+/g, " ").trim();

/** Un único aviso por artista y ejecución, con enlace a su canal. */
function noticeText(name: string, alerts: Alert[], shows: Show[], channelId: string, now: Date, forPush = false): string {
  const n = (k: Alert["kind"]) => alerts.filter((a) => a.kind === k).length;
  const parts: string[] = [];
  if (n("new_event")) parts.push(`${n("new_event")} ${n("new_event") === 1 ? "new date" : "new dates"}`);
  if (n("extra_date")) parts.push(`${n("extra_date")} ${n("extra_date") === 1 ? "extra date" : "extra dates"}`);
  if (n("sale_added")) parts.push(`${n("sale_added")} ${n("sale_added") === 1 ? "new sale" : "new sales"}`);
  if (n("sale_changed")) parts.push(`${n("sale_changed")} ${n("sale_changed") === 1 ? "time change" : "time changes"}`);
  if (n("status_changed")) parts.push("status change (cancelled or postponed)");
  const icon = n("extra_date") ? "➕" : n("new_event") ? "🆕" : n("status_changed") ? "⚠️" : "🎟️";
  const ids = new Set(alerts.map((a) => a.sourceId));
  const places = [...new Set(shows.filter((s) => ids.has(s.sourceId)).map((s) => `${flag(s.venue.country)} ${s.venue.city}`))].slice(0, 6);
  const next = shows
    .flatMap((s) => actionableSales(s, now))
    .filter((w) => w.startsAt)
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!))[0];
  // En Discord, marca de hora (cada uno la ve en su zona); en el iPhone, la hora escrita.
  const when = next
    ? forPush
      ? `${clean(dayFmt.format(new Date(next.startsAt!)))}, ${formatHHmm(next.startsAt!, MADRID)}`
      : `<t:${Math.floor(Date.parse(next.startsAt!) / 1000)}:F>`
    : "";
  const nextTxt = next ? ` · next sale: **${when}** — ${next.kind === "general" ? "General Sale" : next.label}` : "";
  return `${icon} **${name}** · ${parts.join(" · ")}${places.length ? ` (${places.join(", ")})` : ""}${nextTxt} → <#${channelId}>`;
}

/**
 * Publica las fichas de los artistas pendientes: crea su canal si tienen ventas por llegar, edita
 * la ficha si cambió, envía un aviso agrupado y archiva el canal cuando pasa la gira.
 */
export async function publishSheets(env: Env, now: Date, maxDiscordArtists = 3, maxScan = 8): Promise<{ updated: number; notices: number; errors?: string[] }> {
  const errors: string[] = [];
  if (env.DELIVERY_PAUSED === "1") return { updated: 0, notices: 0 };
  // Reclamo atómico: dos ejecuciones simultáneas nunca trabajan el mismo artista (ni crean dos canales).
  const { results: dirty } = await env.DB.prepare(
    `DELETE FROM sheet_dirty WHERE artist_id IN (
       SELECT d.artist_id FROM sheet_dirty d LEFT JOIN follow f ON f.artist_id = d.artist_id
       ORDER BY COALESCE(f.tier, 1) DESC, d.since LIMIT ?) RETURNING artist_id, since`,
  )
    .bind(maxScan)
    .all<{ artist_id: string; since: string }>();
  if (!dirty.length) return { updated: 0, notices: 0 };
  const requeue = (rows: { artist_id: string; since: string }[]) =>
    rows.length
      ? env.DB.batch(rows.map((r) => env.DB.prepare("INSERT OR IGNORE INTO sheet_dirty (artist_id, since) VALUES (?, ?)").bind(r.artist_id, r.since)))
      : Promise.resolve([]);

  const guild = new Guild(env);
  const today = localDateIn(now, MADRID);
  const iso = now.toISOString();
  let touched = 0;
  let notices = 0;

  artists: for (let i = 0; i < dirty.length; i++) {
    const { artist_id } = dirty[i]!;
    try {
    const artist = await env.DB.prepare("SELECT a.name, COALESCE(f.tier, 1) AS tier FROM artist a LEFT JOIN follow f ON f.artist_id = a.id WHERE a.id = ?")
      .bind(artist_id)
      .first<{ name: string; tier: number }>();
    const { results: rows } = await env.DB.prepare("SELECT snapshot_json FROM show WHERE artist_id = ? AND local_date >= ? AND is_package = 0")
      .bind(artist_id, today)
      .all<{ snapshot_json: string }>();
    const allShows = artist ? sheetShows(artist.name, await attachExtraSales(env, rows.map((r) => JSON.parse(r.snapshot_json) as Show)), artist.tier) : [];
    // Una ficha por región (decisión del propietario, 07-12): Europa en TICKETS EU; EE. UU., Asia y el
    // resto en TICKETS US - ASIA. El deporte, una sola ficha.
    const sport = allShows.length > 0 && topicOf(allShows[0]!) !== "music" && topicOf(allShows[0]!) !== "other";
    const { results: existing } = await env.DB.prepare("SELECT region FROM sheet WHERE artist_id = ?").bind(artist_id).all<{ region: Region }>();
    const regions = [...new Set<Region>([...(sport ? ["eu" as Region] : allShows.map((s) => regionOf(s.venue.country))), ...existing.map((r) => r.region)])];
    if (!regions.length) regions.push("eu");
    for (const region of regions) {
    const shows = sport ? (region === "eu" ? allShows : []) : allShows.filter((s) => regionOf(s.venue.country) === region);
    const ids = shows.map((s) => s.sourceId);
    // Avisos de esta región: los de sus fechas (los de la otra región los coge su ficha).
    const inRegion = `alert_id IN (SELECT id FROM alert WHERE json_extract(payload_json, '$.alert.sourceId') IN (${ids.map(() => "?").join(",") || "''"}))`;
    const sheet = await env.DB.prepare("SELECT * FROM sheet WHERE artist_id = ? AND region = ?").bind(artist_id, region).first<SheetRow>();
    // Solo interesa lo accionable: canal mientras quede alguna preventa o venta general por llegar.
    const active = isSheetActive(shows, now);

    // Canal archivado que no debía existir (p. ej. artista ⭐ sin fechas en España): se borra.
    if (!active && sheet?.status === "archived" && !sheet.tracked_sale) {
      await guild.remove(sheet.channel_id);
      await env.DB.prepare("DELETE FROM sheet WHERE artist_id = ? AND region = ?").bind(artist_id, region).run();
      continue;
    }
    if (!artist || (!active && sheet?.status !== "active")) {
      await env.DB.prepare(`UPDATE delivery SET status = 'failed', last_error = 'sin ventas por llegar' WHERE artist_id = ? AND status = 'pending' AND ${inRegion}`).bind(artist_id, ...ids).run();
      continue;
    }
    // Ficha activa sin cambios ni avisos pendientes: no hace falta Discord (no gasta cupo de la pasada).
    const extras = active ? await loadExtras(env, artist_id, shows, now) : {};
    // La tarjeta de Koyrax no va en el canal (decisión del propietario, 01-12): se guarda para el Daily
    // Release y el aviso de gira nueva.
    const msgs = active ? renderArtistSheet({ name: artist.name, tier: artist.tier }, shows, now, extras) : [];
    let card = active ? renderTicketCard({ name: artist.name, tier: artist.tier }, shows, now, extras, sheet?.channel_id) : null;
    const drop = ticketDrop(artist.name, shows, now, extras, artist.tier);
    const channelName = koyraxChannelName(artist.name, drop.risk, drop.dropAt);
    // Imagen de precios (si el trabajo de enriquecer la generó): sustituye al texto del mensaje de precios.
    const img = active ? await env.DB.prepare("SELECT hash, mime FROM price_image WHERE artist_id = ?").bind(artist_id).first<{ hash: string; mime: string }>() : null;
    const hash = stableHash(msgs.join("\u0000").replace(/-# (Actualizado|Updated) <t:\d+:R>/, "") + (img ? `|img:${img.hash}` : ""));
    const pending = await env.DB.prepare(`SELECT 1 AS x FROM delivery WHERE artist_id = ? AND status = 'pending' AND ${inRegion} LIMIT 1`).bind(artist_id, ...ids).first();
    if (active && sheet?.status === "active" && hash === sheet.content_hash && !pending) {
      if (!sheet.tracked_sale || !sheet.rendered_json) {
        await env.DB.prepare("UPDATE sheet SET tracked_sale = 1, rendered_json = ? WHERE artist_id = ? AND region = ?").bind(JSON.stringify(msgs), artist_id, region).run();
      }
      // La tarjeta (para el Daily Release) se guarda aunque la ficha no cambie.
      if (card) await env.DB.prepare("UPDATE sheet SET card_json = ? WHERE artist_id = ? AND region = ?").bind(JSON.stringify(card), artist_id, region).run();
      continue;
    }
    if (++touched > maxDiscordArtists) {
      await requeue(dirty.slice(i));
      break artists;
    }

    // Ya no queda ninguna venta por llegar: si GIRA la siguió, el canal pasa a 📦 ARCHIVO; si nunca la
    // tuvo (canal creado por error), se borra.
    if (!active && sheet) {
      if (sheet.tracked_sale) {
        await guild.move(sheet.channel_id, await guild.categoryWithRoom(ARCHIVO));
        await env.DB.prepare("UPDATE sheet SET status = 'archived', updated_at = ? WHERE artist_id = ? AND region = ?").bind(iso, artist_id, region).run();
      } else {
        await guild.remove(sheet.channel_id);
        await env.DB.prepare("DELETE FROM sheet WHERE artist_id = ? AND region = ?").bind(artist_id, region).run();
      }
      await env.DB.prepare(`UPDATE delivery SET status = 'failed', last_error = 'sin ventas por llegar' WHERE artist_id = ? AND status = 'pending' AND ${inRegion}`).bind(artist_id, ...ids).run();
      continue;
    }

    const base = sport ? DEPORTES : region === "eu" ? GIRAS : GIRAS_US;

    let channelId = sheet?.channel_id;
    if (!channelId) {
      // Servidor lleno: se borra el canal archivado más antiguo; si no hay ninguno, se espera.
      if ((await guild.count()) >= GUILD_CHANNEL_CAP) {
        const oldest = await env.DB.prepare("SELECT artist_id, region, channel_id FROM sheet WHERE status = 'archived' ORDER BY updated_at LIMIT 1").first<{
          region: Region;
          artist_id: string;
          channel_id: string;
        }>();
        if (!oldest) {
          console.log(`publishSheets: servidor lleno, ${artist.name} espera`);
          continue;
        }
        await guild.remove(oldest.channel_id);
        await env.DB.prepare("DELETE FROM sheet WHERE artist_id = ? AND region = ?").bind(oldest.artist_id, oldest.region).run();
      }
      channelId = await guild.createText(channelName, await guild.categoryWithRoom(base), `${artist.name} · Koyrax tickets (info only)`);
      await env.DB.prepare("INSERT INTO sheet (artist_id, region, channel_id, updated_at) VALUES (?, ?, ?, ?)").bind(artist_id, region, channelId, iso).run();
    } else if (sheet?.status === "archived") {
      await guild.move(channelId, await guild.categoryWithRoom(base));
      await env.DB.prepare("UPDATE sheet SET status = 'active' WHERE artist_id = ? AND region = ?").bind(artist_id, region).run();
    }
    // Nombre de Koyrax («🟢「13-11」Name»): cambia con el drop o el riesgo.
    await guild.rename(channelId, channelName).catch((e) => console.log(`renombrar ${artist.name}: ${String(e)}`));
    // La tarjeta enlaza a su propio canal (en un canal nuevo aún no se conocía el id).
    if (!sheet?.channel_id) card = renderTicketCard({ name: artist.name, tier: artist.tier }, shows, now, extras, channelId);
    if (card) await env.DB.prepare("UPDATE sheet SET card_json = ? WHERE artist_id = ? AND region = ?").bind(JSON.stringify(card), artist_id, region).run();

    // Ficha: editar los mensajes existentes en vez de publicar otros nuevos.
    if (hash !== sheet?.content_hash) {
      const ids: string[] = JSON.parse(sheet?.message_ids ?? "[]");
      const prevMsgs: string[] = sheet?.rendered_json ? JSON.parse(sheet.rendered_json) : [];
      const next: string[] = [];
      // Los ids se guardan aunque la pasada falle a medias: un mensaje publicado nunca queda huérfano
      // (antes, un 429 a mitad dejaba copias de la ficha que ya nadie editaba).
      const saveIds = (list: string[]) =>
        env.DB.prepare("UPDATE sheet SET message_ids = ? WHERE artist_id = ? AND region = ?").bind(JSON.stringify(list), artist_id, region).run();
      try {
        for (let i = 0; i < msgs.length; i++) {
          // Sin vistas previas de enlaces (la ficha tiene muchos y ensuciarían el canal).
          const isPrices = img && msgs[i]!.startsWith(PRICES_HEADER);
          // La tarjeta es un embed (sin flags 4, que lo ocultaría); el texto, sin embeds ni vistas previas.
          const isCard = msgs[i]!.startsWith(CARD);
          const body = isCard
            ? { content: "", embeds: [JSON.parse(msgs[i]!.slice(CARD.length))], allowed_mentions: { parse: [] }, flags: 0 }
            : { content: isPrices ? PRICES_HEADER : msgs[i], embeds: [], allowed_mentions: { parse: [] }, flags: 4 };
          const once = async (method: "POST" | "PATCH", path: string) =>
            isPrices ? discordUpload(env, method, path, body, await loadImage(env, artist_id, img!.mime)) : discordFetch(env, method, path, body);
          // Discord limita las ediciones (~5 cada 5 s por canal): se espera lo que pide y se reintenta.
          const send = async (method: "POST" | "PATCH", path: string) => {
            let r = await once(method, path);
            for (let t = 0; t < 3 && r.status === 429 && retryAfterMs(r) <= 6000; t++) {
              await new Promise((ok) => setTimeout(ok, retryAfterMs(r)));
              r = await once(method, path);
            }
            return r;
          };
          // Mensaje de texto idéntico al publicado: no se toca (ahorra llamadas a Discord).
          if (ids[i] && !isPrices && prevMsgs[i] === msgs[i]) {
            next.push(ids[i]!);
            continue;
          }
          if (ids[i]) {
            const r = await send("PATCH", `/channels/${channelId}/messages/${ids[i]}`);
            if (r.ok) {
              next.push(ids[i]!);
              continue;
            }
            // Solo se publica otro si el mensaje ya no existe; cualquier otro fallo se reintenta luego.
            if (r.status !== 404) throw new Error(`Discord editar ficha HTTP ${r.status}`);
          }
          const r = await send("POST", `/channels/${channelId}/messages`);
          if (!r.ok) throw new Error(`Discord publicar ficha HTTP ${r.status}`);
          next.push(((await r.json()) as { id: string }).id);
        }
      } catch (e) {
        // Progreso parcial: los mensajes ya editados no se repiten en la siguiente pasada.
        await saveIds([...next, ...ids.slice(next.length)]);
        const partial = [...msgs.slice(0, next.length), ...prevMsgs.slice(next.length)];
        await env.DB.prepare("UPDATE sheet SET rendered_json = ? WHERE artist_id = ? AND region = ?").bind(JSON.stringify(partial), artist_id, region).run();
        throw e;
      }
      for (const old of ids.slice(msgs.length)) await discordFetch(env, "DELETE", `/channels/${channelId}/messages/${old}`);
      await removeStrays(env, channelId, new Set(next)).catch((e) => console.log(`limpieza ${artist.name}: ${String(e)}`));
      await env.DB.prepare("UPDATE sheet SET message_ids = ?, content_hash = ?, tracked_sale = 1, rendered_json = ?, updated_at = ? WHERE artist_id = ? AND region = ?")
        .bind(JSON.stringify(next), hash, JSON.stringify(msgs), iso, artist_id, region)
        .run();
    } else if (!sheet?.tracked_sale) {
      await env.DB.prepare("UPDATE sheet SET tracked_sale = 1 WHERE artist_id = ? AND region = ?").bind(artist_id, region).run();
    }

    // Aviso agrupado (uno por artista) en el canal temático, con enlace al canal del artista.
    const { results: claimed } = await env.DB.prepare(
      `UPDATE delivery SET status = 'sending', claimed_at = ? WHERE artist_id = ? AND status = 'pending' AND ${inRegion} RETURNING id, alert_id, channel`,
    )
      .bind(iso, artist_id, ...ids)
      .all<{ id: number; alert_id: number; channel: string }>();
    if (claimed.length) {
      const { results: payloads } = await env.DB.prepare(`SELECT payload_json FROM alert WHERE id IN (${claimed.map(() => "?").join(",")})`)
        .bind(...claimed.map((c) => c.alert_id))
        .all<{ payload_json: string }>();
      // Solo avisos de fechas que están en la ficha (nada de hoteles, festivales ajenos ni ventas pasadas).
      const inSheet = new Set(shows.filter((s) => actionableSales(s, now).length > 0).map((s) => s.sourceId));
      const alerts = payloads.map((p) => (JSON.parse(p.payload_json) as { alert: Alert }).alert).filter((a) => inSheet.has(a.sourceId));
      const channels = claimed.map((c) => c.channel);
      // Qué se publica (decisión del propietario, 07-12): el deporte en su canal; de música, solo las fechas
      // extra de una gira que ya salió a la venta. Lo demás ya está en Daily Release, Weekly y el canal.
      const started = (a: Alert) => shows.some((x) => x.sourceId !== a.sourceId && x.sales.some((w) => w.startsAt && Date.parse(w.startsAt) <= now.getTime()));
      const sportTarget = channels.find((c) => SPORT_CHANNELS.has(c));
      const toPost = sportTarget ? alerts : alerts.filter((a) => a.kind === "extra_date" && started(a));
      const target = sportTarget ?? "fechas-extra";
      const dest = toPost.length ? await guild.byName(target) : undefined;
      const ids = claimed.map((c) => c.id);
      const mark = (status: string, err: string | null) =>
        env.DB.prepare(`UPDATE delivery SET status = ?, attempts = attempts + 1, sent_at = ?, last_error = ? WHERE id IN (${ids.map(() => "?").join(",")})`)
          .bind(status, status === "sent" ? iso : null, err, ...ids)
          .run();
      const urgent = alerts.some((a) => decideDelivery(a, now) === "now");
      if (!alerts.length) {
        await mark("failed", "fuera de la ficha");
      } else if (!toPost.length) {
        await mark("failed", "no se publica (solo fechas extra de giras ya a la venta)");
      } else if (!dest) {
        await mark("failed", `sin canal #${target}`);
      } else {
        // Mención al rol solo si es 🟢 y ⭐⭐⭐ (no abusar de las menciones).
        const drop = ticketDrop(artist.name, shows, now, extras, artist.tier);
        const mention = drop.risk <= 1 && artist.tier >= 3 ? await guild.roleMentions(shows.map((x) => x.venue.country), !!sportTarget) : "";
        const res = await discordFetch(env, "POST", `/channels/${dest.id}/messages`, {
          content: `${mention ? `${mention}\n` : ""}${noticeText(artist.name, toPost, shows, channelId, now)}`,
          allowed_mentions: { parse: mention ? ["roles"] : [] },
          flags: 4 | (urgent || mention ? 0 : 4096),
        });
        // Un fallo (p. ej. 429) no gasta intentos: el catch lo devuelve a pendiente y reencola al artista.
        if (!res.ok) throw new Error(`Discord aviso HTTP ${res.status}`);
        await mark("sent", null);
        notices++;
      }
      // Push al iPhone del propietario (todos los avisos): de noche (01–08) solo si es urgente.
      if (alerts.length && (urgent || !isQuietTime(now))) {
        await pushAll(env, { title: artist.name, body: noticeText(artist.name, alerts, shows, channelId, now, true).replace(/\*\*/g, "").replace(/ → <#\d+>$/, ""), url: `/app/#gira-${artist_id}`, tag: `n-${artist_id}` }).catch(() => 0);
      }
    }
    }
    } catch (e) {
      // Discord falló: este artista vuelve a la cola (nada se pierde). Con 429 se para la pasada; con
      // otro error se sigue con los demás para que uno roto no bloquee al resto.
      await env.DB.prepare("UPDATE delivery SET status = 'pending' WHERE artist_id = ? AND status = 'sending'").bind(artist_id).run();
      const msg = `${new Date().toISOString().slice(11, 16)} ${artist_id}: ${String(e).slice(0, 160)}`;
      errors.push(msg);
      await env.DB.prepare("INSERT INTO setting (key, value) VALUES ('sheets_last_error', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(msg).run();
      console.log(`publishSheets: ${msg}`);
      if (/HTTP 429/.test(String(e))) {
        await requeue(dirty.slice(i));
        break;
      }
      await requeue([dirty[i]!]);
    }
  }
  return { updated: Math.min(touched, maxDiscordArtists), notices, ...(errors.length ? { errors } : {}) };
}

const PRICES_HEADER = "## 💶 Official prices";

/** Espera que pide Discord en un 429 (cabecera Retry-After, en segundos); infinita si no la da (no se reintenta). */
function retryAfterMs(r: Response): number {
  const s = Number(r.headers.get("retry-after") ?? r.headers.get("x-ratelimit-reset-after"));
  return Number.isFinite(s) && s > 0 ? Math.ceil(s * 1000) + 100 : Infinity;
}

/** Imagen de precios guardada en trozos binarios (se juntan sin decodificar nada). */
async function loadImage(env: Env, artistId: string, mime: string): Promise<{ name: string; type: string; bytes: Uint8Array }> {
  const { results } = await env.DB.prepare("SELECT data FROM price_image_chunk WHERE artist_id = ? ORDER BY idx").bind(artistId).all<{ data: ArrayBuffer | number[] }>();
  const parts = results.map((r) => (r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data)));
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.length;
  }
  return { name: mime === "image/png" ? "precios.png" : "precios.jpg", type: mime, bytes };
}

/**
 * En el canal del artista solo queda su ficha: se borran los mensajes del bot que no son parte de ella
 * (copias antiguas, "Novedad" de prensa). Dos subpeticiones: leer y borrar en bloque.
 */
async function removeStrays(env: Env, channelId: string, keep: Set<string>): Promise<number> {
  const res = await discordFetch(env, "GET", `/channels/${channelId}/messages?limit=100`);
  if (!res.ok) return 0;
  const recent = Date.now() - 13 * 86_400_000; // el borrado en bloque solo admite mensajes de < 14 días
  const strays = ((await res.json()) as { id: string; timestamp: string; author?: { bot?: boolean } }[]).filter(
    (m) => m.author?.bot && !keep.has(m.id),
  );
  const bulk = strays.filter((m) => Date.parse(m.timestamp) > recent).map((m) => m.id);
  if (bulk.length >= 2 && (await discordFetch(env, "POST", `/channels/${channelId}/messages/bulk-delete`, { messages: bulk })).ok) return bulk.length;
  let n = 0;
  for (const m of strays.slice(0, 5)) if ((await discordFetch(env, "DELETE", `/channels/${channelId}/messages/${m.id}`)).ok) n++;
  return n;
}

/** Ficha de un artista tal como se ve en Discord (para la app). Null si no tiene ventas por llegar. */
export async function renderSheetFor(env: Env, artistId: string, now: Date): Promise<{ name: string; messages: string[] } | null> {
  const artist = await env.DB.prepare("SELECT a.name, COALESCE(f.tier, 1) AS tier FROM artist a LEFT JOIN follow f ON f.artist_id = a.id WHERE a.id = ?")
    .bind(artistId)
    .first<{ name: string; tier: number }>();
  if (!artist) return null;
  const { results: rows } = await env.DB.prepare("SELECT snapshot_json FROM show WHERE artist_id = ? AND local_date >= ? AND is_package = 0")
    .bind(artistId, localDateIn(now, MADRID))
    .all<{ snapshot_json: string }>();
  const shows = sheetShows(artist.name, await attachExtraSales(env, rows.map((r) => JSON.parse(r.snapshot_json) as Show)), artist.tier);
  if (!isSheetActive(shows, now)) return null;
  return { name: artist.name, messages: renderArtistSheet({ name: artist.name, tier: artist.tier }, shows, now, await loadExtras(env, artistId, shows, now)) };
}

/**
 * Cada 15 min, todas las fichas activas pasan a "pendientes": así una preventa que ya empezó desaparece
 * de su canal y, cuando no queda ninguna, el canal se archiva. Solo se toca Discord si la ficha cambió.
 */
export async function refreshActiveSheets(env: Env, now: Date): Promise<number> {
  const slot = `${now.toISOString().slice(0, 14)}${Math.floor(now.getUTCMinutes() / 15)}`;
  const done = await env.DB.prepare("SELECT value FROM setting WHERE key = 'sheets_refresh'").first<{ value: string }>();
  if (done?.value === slot) return 0;
  const r = await env.DB.prepare("INSERT OR IGNORE INTO sheet_dirty (artist_id, since) SELECT artist_id, ? FROM sheet WHERE status = 'active'").bind(now.toISOString()).run();
  await env.DB.prepare("INSERT INTO setting (key, value) VALUES ('sheets_refresh', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(slot).run();
  return r.meta.changes ?? 0;
}
