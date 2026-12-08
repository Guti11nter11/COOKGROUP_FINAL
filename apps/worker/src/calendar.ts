import { attachExtraSales } from "./livenation";
import {
  formatHHmm,
  localDateIn,
  regionSql,
  MADRID,
  remindersDue,
  renderDigest,
  renderReminder,
  renderWeek,
  tomorrowIn,
  renderWeeklyThanks,
  TEST_GUILD,
  sheetShows,
  actionableSales,
  stableHash,
  toIcs,
  type Alert,
  type SaleSlot,
  type Show,
} from "@gira/core";
import { discordFetch } from "./discord-client";
import type { Env } from "./env";
import { setupToken } from "./auth";
import { pushAll } from "./push";
import { Guild } from "./sheets";

/** Ventas por llegar de las fichas activas, agrupadas por artista + etiqueta + hora. */
export async function loadSlots(env: Env, now: Date): Promise<SaleSlot[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.artist_id, a.name, h.channel_id, s.snapshot_json, COALESCE(f.tier, 1) AS tier FROM show s
       JOIN sheet h ON h.artist_id = s.artist_id AND h.status = 'active'
         AND (h.region = ${regionSql("s.country")} OR (SELECT COUNT(*) FROM sheet h2 WHERE h2.artist_id = s.artist_id AND h2.status = 'active') = 1)
       JOIN artist a ON a.id = s.artist_id
       LEFT JOIN follow f ON f.artist_id = s.artist_id
      WHERE s.local_date >= ? AND s.is_package = 0`,
  )
    .bind(localDateIn(now, MADRID))
    .all<{ artist_id: string; name: string; channel_id: string; snapshot_json: string; tier: number }>();
  const byArtist = new Map<string, { id: string; name: string; channel: string; tier: number; shows: Show[] }>();
  for (const r of results) {
    // Una entrada por artista y canal (Europa y EE. UU./Asia tienen canal propio).
    const key = `${r.artist_id}|${r.channel_id}`;
    const e = byArtist.get(key) ?? { id: r.artist_id, name: r.name, channel: r.channel_id, tier: r.tier, shows: [] };
    e.shows.push(JSON.parse(r.snapshot_json) as Show);
    byArtist.set(key, e);
  }
  const slots = new Map<string, SaleSlot>();
  for (const e of byArtist.values()) {
    const artistId = e.id;
    for (const s of sheetShows(e.name, await attachExtraSales(env, e.shows), e.tier)) {
      for (const w of actionableSales(s, now)) {
        if (!w.startsAt) continue;
        const k = `${artistId}|${e.channel}|${w.label.toLowerCase()}|${w.startsAt}`;
        const slot = slots.get(k) ?? { artistId, artist: e.name, channelId: e.channel, label: w.kind === "general" ? "General Sale" : w.label, startsAt: w.startsAt, dates: [] };
        if (!slot.dates.some((d) => d.url === s.url)) slot.dates.push({ city: s.venue.city, country: s.venue.country, localDate: s.localDate, url: s.url });
        slots.set(k, slot);
      }
    }
  }
  return [...slots.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

async function setting(env: Env, key: string): Promise<string | null> {
  return (await env.DB.prepare("SELECT value FROM setting WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
}
const putSetting = (env: Env, key: string, value: string) =>
  env.DB.prepare("INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(key, value).run();

async function post(env: Env, channelId: string, content: string, silent: boolean): Promise<string | null> {
  const res = await discordFetch(env, "POST", `/channels/${channelId}/messages`, { content, allowed_mentions: { parse: [] }, flags: silent ? 4096 | 4 : 4 });
  return res.ok ? ((await res.json()) as { id: string }).id : null;
}

/** Novedades del día para el resumen: giras y fechas nuevas por artista (últimas 12 h). */
async function newsSince(env: Env, since: Date): Promise<{ artist: string; text: string; channelId: string | null }[]> {
  const { results } = await env.DB.prepare(
    `SELECT al.payload_json, h.channel_id FROM alert al JOIN show s ON s.source_id = al.source_id
       LEFT JOIN sheet h ON h.artist_id = s.artist_id AND h.status = 'active'
      WHERE al.created_at >= ? AND al.kind IN ('new_event', 'extra_date', 'sale_added') LIMIT 300`,
  )
    .bind(since.toISOString())
    .all<{ payload_json: string; channel_id: string | null }>();
  const by = new Map<string, { channel: string | null; counts: Map<string, number> }>();
  for (const r of results) {
    if (!r.channel_id) continue; // solo lo que tiene ventas por llegar (ficha activa)
    const a = (JSON.parse(r.payload_json) as { alert: Alert }).alert;
    const e = by.get(a.artistName) ?? { channel: r.channel_id, counts: new Map() };
    e.counts.set(a.kind, (e.counts.get(a.kind) ?? 0) + 1);
    by.set(a.artistName, e);
  }
  const words: Record<string, [string, string]> = { new_event: ["new date", "new dates"], extra_date: ["extra date", "extra dates"], sale_added: ["new sale", "ventas nuevas"] };
  return [...by].map(([artist, e]) => ({
    artist,
    channelId: e.channel,
    text: [...e.counts].map(([k, n]) => `${n} ${words[k]![n === 1 ? 0 : 1]}`).join(" · "),
  }));
}

/**
 * Reloj de GIRA (cada 5 min): recordatorios T-1 h / T-10 min, resumen diario de las 22:00 (hora de
 * Madrid; uno al día, decisión del propietario) y el mensaje fijo de #esta-semana.
 */
export async function runCalendar(env: Env, now: Date): Promise<{ reminders: number; digest: boolean; week: boolean }> {
  if (env.DELIVERY_PAUSED === "1") return { reminders: 0, digest: false, week: false };
  const slots = await loadSlots(env, now);
  const guild = new Guild(env);
  const result = { reminders: 0, digest: false, week: false };

  // 1) Recordatorios.
  const { results: sentRows } = await env.DB.prepare("SELECT key FROM reminder_sent WHERE sent_at >= ?")
    .bind(new Date(now.getTime() - 3 * 86_400_000).toISOString())
    .all<{ key: string }>();
  const due = remindersDue(slots, new Set(sentRows.map((r) => r.key)), now);
  const rec = due.length ? await guild.byName("recordatorios") : undefined;
  // Un solo mensaje por hora de inicio y tipo de recordatorio, con una línea por artista
  // (p. ej. las 4 preventas de RAYE y la de U2 a las 11:00 van juntas).
  const groups = new Map<string, typeof due>();
  for (const d of due) {
    const k = `${d.slot.startsAt}|${d.reminder.key}`;
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  for (const group of [...groups.values()].slice(0, 4)) {
    if (!rec) break;
    const d = group[0]!;
    const byArtist = new Map<string, { slot: (typeof due)[number]["slot"]; labels: string[] }>();
    for (const g of group) {
      const cur = byArtist.get(g.slot.artistId);
      if (!cur) byArtist.set(g.slot.artistId, { slot: { ...g.slot }, labels: [g.slot.label] });
      else {
        if (!cur.labels.includes(g.slot.label)) cur.labels.push(g.slot.label);
        cur.slot.dates = [...new Map([...cur.slot.dates, ...g.slot.dates].map((x) => [x.url, x])).values()];
      }
    }
    const lines = [...byArtist.values()];
    // Los de 1 h y 10 min siempre suenan (son urgentes, también de noche).
    if (!(await post(env, rec.id, renderReminder(lines, d.reminder.text), false))) break;
    const iso = now.toISOString();
    await env.DB.batch(
      group
        .flatMap((g) => [`${g.slot.artistId}|${g.slot.label.toLowerCase()}|${g.slot.startsAt}|${g.reminder.key}`, ...g.skip])
        .map((k) => env.DB.prepare("INSERT OR IGNORE INTO reminder_sent (key, sent_at) VALUES (?, ?)").bind(k, iso)),
    );
    result.reminders++;
    await pushAll(env, {
      title: `⏰ ${d.reminder.text[0]!.toUpperCase()}${d.reminder.text.slice(1)} · ${formatHHmm(d.slot.startsAt, MADRID)}`,
      body: lines.map((l) => `${l.slot.artist} (${l.labels.join(", ")})`).join(" · "),
      url: "/app/",
      tag: `r-${d.slot.startsAt}-${d.reminder.key}`,
    }).catch(() => 0);
  }

  // 2) Daily Release: una vez al día a las 22:01 (Madrid), solo con las ventas de mañana y, debajo, la
  //    tarjeta de Koyrax de cada artista que vende mañana (decisión del propietario, 01-12).
  const hhmm = formatHHmm(now.toISOString(), MADRID);
  const day = localDateIn(now, MADRID);
  if (hhmm >= "22:01" && hhmm < "22:16" && !(await env.DB.prepare("SELECT 1 AS x FROM setting WHERE key LIKE ? LIMIT 1").bind(`digest|${day}|%`).first())) {
    const ch = await guild.byName("daily-release");
    if (ch) {
      const tomorrow = tomorrowIn(now);
      const due = slots.filter((x) => localDateIn(new Date(x.startsAt), MADRID) === tomorrow && Date.parse(x.startsAt) > now.getTime());
      // Mención a los roles de tickets de las regiones que venden mañana (decisión del propietario, 07-12).
      const mention = due.length ? await guild.roleMentions(due.flatMap((x) => x.dates.map((d) => d.country))) : "";
      let ok = true;
      const msgs = renderDigest(slots, now);
      for (let i = 0; i < msgs.length; i++) {
        const content = i === 0 && mention ? `${mention}\n${msgs[i]}` : msgs[i]!;
        ok = ok && (await discordFetch(env, "POST", `/channels/${ch.id}/messages`, { content, allowed_mentions: { parse: mention ? ["roles"] : [] }, flags: 4 })).ok;
      }
      const cards: object[] = [];
      for (const channelId of new Set(due.map((x) => x.channelId).filter((c): c is string => !!c))) {
        const row = await env.DB.prepare("SELECT card_json FROM sheet WHERE channel_id = ? AND status = 'active'").bind(channelId).first<{ card_json: string | null }>();
        if (row?.card_json) cards.push(JSON.parse(row.card_json));
      }
      // Discord admite 10 tarjetas por mensaje.
      for (let i = 0; ok && i < cards.length; i += 10) {
        ok = (await discordFetch(env, "POST", `/channels/${ch.id}/messages`, { embeds: cards.slice(i, i + 10), allowed_mentions: { parse: [] }, flags: 4096 })).ok;
      }
      if (ok) {
        await putSetting(env, `digest|${day}|22:01`, now.toISOString());
        result.digest = true;
      }
    }
  }

  // 3) Weekly: domingos a las 19:00 (Madrid), un mensaje nuevo con los 7 días siguientes.
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: MADRID, weekday: "short" }).format(now);
  if (weekday === "Sun" && hhmm >= "19:00" && hhmm < "19:15" && !(await setting(env, `weekly|${day}`))) {
    const ch = await guild.byName("esta-semana");
    if (ch) {
      let ok = true;
      for (const m of renderWeek(slots, now)) ok = ok && !!(await post(env, ch.id, m, false));
      if (ok) {
        await putSetting(env, `weekly|${day}`, now.toISOString());
        result.week = true;
      }
    }
  }
  // 4) Cierre de semana: domingos a las 20:00 (Madrid), en los anuncios generales de la comunidad con
  //    @everyone (decisión del propietario, 08-12: @everyone solo para anuncios generales).
  if (env.DISCORD_GUILD_ID !== TEST_GUILD && weekday === "Sun" && hhmm >= "20:00" && hhmm < "20:15" && !(await setting(env, `thanks|${day}`))) {
    const next7 = slots.filter((x) => Date.parse(x.startsAt) > now.getTime() && Date.parse(x.startsAt) <= now.getTime() + 7 * 86_400_000);
    const byArtist = new Map<string, number>();
    for (const x of next7) byArtist.set(x.artist, (byArtist.get(x.artist) ?? 0) + 1);
    const drops = await env.DB.prepare("SELECT COUNT(*) AS n FROM drop_item WHERE archived = 0").first<{ n: number }>();
    const text = renderWeeklyThanks({ salesNext7: next7.length, artists: byArtist.size, drops: drops?.n ?? 0, topArtists: [...byArtist].sort((a, b) => b[1] - a[1]).map(([a]) => a) }, now);
    const ok = (await discordFetch(env, "POST", `/channels/${ANNOUNCE_CHANNEL}/messages`, { content: text, allowed_mentions: { parse: ["everyone"] } })).ok;
    if (ok) await putSetting(env, `thanks|${day}`, now.toISOString());
  }
  return result;
}

/** Anuncios generales del servidor de la comunidad («📢 Announcement», categoría PRINCIPAL). */
export const ANNOUNCE_CHANNEL = "1394214860098633819";

/**
 * Panel de estado de Koyrax: un mensaje fijo en el canal 📢 (privado) del servidor de la comunidad,
 * editado como mucho una vez por hora (decisión del propietario, 07-12: no en el servidor público).
 */
export const STATUS_CHANNEL = "1393605492722368693";
export async function updateStatusPanel(env: Env, now: Date): Promise<boolean> {
  if (env.DELIVERY_PAUSED === "1") return false;
  const hourKey = now.toISOString().slice(0, 13);
  if ((await setting(env, "status_hour")) === hourKey) return false;
  const today = now.toISOString().slice(0, 10);
  const c = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM follow) AS follows, (SELECT COUNT(*) FROM follow WHERE tier >= 3) AS starred, (SELECT COUNT(*) FROM show WHERE local_date >= ?) AS shows,
            (SELECT COUNT(*) FROM sheet WHERE status = 'active' AND region = 'eu') AS eu, (SELECT COUNT(*) FROM sheet WHERE status = 'active' AND region = 'us') AS us,
            (SELECT COUNT(*) FROM sheet WHERE status = 'archived') AS archived, (SELECT COUNT(*) FROM delivery WHERE status = 'pending') AS pending,
            (SELECT COUNT(*) FROM delivery WHERE status = 'sent' AND sent_at >= ?) AS sent24,
            (SELECT COALESCE(SUM(calls), 0) FROM quota_usage WHERE service = 'ticketmaster' AND day = ?) AS tm,
            (SELECT COUNT(*) FROM show_price) AS priced, (SELECT COUNT(*) FROM venue_info WHERE capacity IS NOT NULL) AS venues,
            (SELECT COUNT(*) FROM artist_resale) AS resale, (SELECT COUNT(*) FROM artist_signup) AS signups,
            (SELECT COUNT(*) FROM drop_item WHERE vertical = 'sneakers' AND (drop_date IS NULL OR drop_date >= ?)) AS sneakers,
            (SELECT COUNT(*) FROM drop_item WHERE vertical = 'collectibles' AND (drop_date IS NULL OR drop_date >= ?)) AS collectibles,
            (SELECT COUNT(*) FROM job_run WHERE started_at >= ? AND ok = 0) AS failed24`,
  )
    .bind(today, new Date(now.getTime() - 86_400_000).toISOString(), today, today, today, new Date(now.getTime() - 86_400_000).toISOString())
    .first<Record<string, number>>();
  const last = await env.DB.prepare("SELECT started_at, ok FROM job_run ORDER BY id DESC LIMIT 1").first<{ started_at: string; ok: number | null }>();
  const ok = last?.ok === 1 && now.getTime() - Date.parse(last.started_at) < 15 * 60_000;
  const slots = await loadSlots(env, now);
  const tomorrow = tomorrowIn(now);
  const inDays = (d: number) => slots.filter((x) => Date.parse(x.startsAt) > now.getTime() && Date.parse(x.startsAt) <= now.getTime() + d * 86_400_000);
  const nextSale = slots.find((x) => Date.parse(x.startsAt) > now.getTime());
  const err = await setting(env, "sheets_last_error");
  const daily = await env.DB.prepare("SELECT key FROM setting WHERE key LIKE 'digest|%' ORDER BY key DESC LIMIT 1").first<{ key: string }>();
  const weekly = await env.DB.prepare("SELECT key FROM setting WHERE key LIKE 'weekly|%' ORDER BY key DESC LIMIT 1").first<{ key: string }>();
  const { results: jobs } = await env.DB.prepare("SELECT key FROM setting WHERE key LIKE 'dispatch|%'").all<{ key: string }>();
  const text = [
    `## ${ok ? "🟢" : "🟠"} Koyrax status`,
    `**Radar:** last cycle <t:${Math.floor(Date.parse(last?.started_at ?? now.toISOString()) / 1000)}:R>${ok ? "" : " · ⚠️ check"} · failed cycles (24 h): ${c?.failed24 ?? 0}`,
    `**Artists followed:** ${c?.follows ?? 0} (⭐⭐⭐ ${c?.starred ?? 0}) · future dates: ${c?.shows ?? 0}`,
    `**Ticket channels:** 🎟️ EU ${c?.eu ?? 0} · 🎫 US-ASIA ${c?.us ?? 0} · archived ${c?.archived ?? 0}`,
    `**Sales:** tomorrow ${slots.filter((x) => localDateIn(new Date(x.startsAt), MADRID) === tomorrow).length} · next 7 days ${inDays(7).length}${nextSale ? ` · next: **${nextSale.artist}** <t:${Math.floor(Date.parse(nextSale.startsAt) / 1000)}:R>` : ""}`,
    `**Alerts:** sent (24 h) ${c?.sent24 ?? 0} · pending ${c?.pending ?? 0}`,
    `**Data:** dates with price ${c?.priced ?? 0} · venues with capacity ${c?.venues ?? 0} · artists with resale ${c?.resale ?? 0} · sign-up links ${c?.signups ?? 0}`,
    `**Drops:** 👟 sneakers ${c?.sneakers ?? 0} · 🎮 collectibles ${c?.collectibles ?? 0}`,
    `**Posts:** last Daily ${daily ? daily.key.split("|")[1] : "—"} · last Weekly ${weekly ? weekly.key.split("|")[1] : "—"} · jobs launched today ${jobs.length}`,
    `**Ticketmaster today:** ${c?.tm ?? 0} / 5,000 calls`,
    ...(err ? [`**Last error:** \`${err.slice(0, 160)}\``] : []),
    `-# Updated <t:${Math.floor(now.getTime() / 1000)}:R> · every hour`,
  ].join("\n");
  const id = await setting(env, "status_msg_koyrax");
  const body = { content: text, allowed_mentions: { parse: [] }, flags: 4 };
  if (!(id && (await discordFetch(env, "PATCH", `/channels/${STATUS_CHANNEL}/messages/${id}`, body)).ok)) {
    const newId = await post(env, STATUS_CHANNEL, text, true);
    if (newId) await putSetting(env, "status_msg_koyrax", newId);
  }
  await putSetting(env, "status_hour", hourKey);
  return true;
}

/** Token privado del calendario (derivado de una clave secreta; nunca en el repo). */
export async function icsToken(env: Env): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gira-ics:${env.TICKETMASTER_API_KEY}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export async function calendarIcs(env: Env, now: Date): Promise<string> {
  return toIcs(await loadSlots(env, now), now);
}

/** Publica una vez en #estado el enlace del calendario para suscribirse desde el iPhone. */
