import { dropRisk, isProfitable, isUpcoming, koyraxChannelName, renderDropCard, stableHash, type Drop, type Vertical } from "@gira/core";
import { discordFetch } from "./discord-client";
import { Guild } from "./sheets";
import type { Env } from "./env";

export interface DropsInput {
  vertical: Vertical;
  items: Drop[];
}

/** Canal de releases, categoría de los canales por drop, su archivo y el rol a mencionar, por vertical. */
const VERTICAL: Record<Vertical, { releases: string; category: string; archive: string; role: string }> = {
  sneakers: { releases: "releases-sneakers", category: "👟 SNEAKERS", archive: "📁 ARCHIVED SNEAKERS", role: "sneakers" },
  collectibles: { releases: "releases-collectibles", category: "🎮 LUCKY COLLECTIBLES", archive: "📁 ARCHIVED COLLECTIBLES", role: "lucky collectibles" },
};
const MAX_DISCORD = 12;

interface Row {
  hash: string;
  channel_id: string | null;
  message_id: string | null;
  item_channel_id: string | null;
  item_message_id: string | null;
}

/**
 * Drops leídos por el trabajo de Actions: solo los rentables y por llegar. Cada uno tiene su canal
 * «🟢「12-12」nombre» con la tarjeta de Koyrax y la misma tarjeta en el canal de releases (con mención al rol
 * de la vertical la primera vez). Si cambian sus datos, se editan en su sitio; pasado el drop, el canal va
 * al archivo. Cada vertical va por separado (nada de mezclar sneakers y tickets en un mismo mensaje).
 */
export async function ingestDrops(env: Env, body: DropsInput, now: Date): Promise<{ kept: number; posted: number; edited: number; skipped: number; archived: number; removed: number }> {
  const out = { kept: 0, posted: 0, edited: 0, skipped: 0, archived: 0, removed: 0 };
  const v = VERTICAL[body?.vertical];
  if (!v) return out;
  const guild = new Guild(env);
  const paused = env.DELIVERY_PAUSED === "1";
  let ops = 0;

  // Archivo: los canales de drops ya pasados.
  if (!paused) {
    const today = now.toISOString().slice(0, 10);
    const { results: old } = await env.DB.prepare(
      "SELECT id, item_channel_id FROM drop_item WHERE vertical = ? AND archived = 0 AND item_channel_id IS NOT NULL AND drop_date IS NOT NULL AND drop_date < ? LIMIT 5",
    )
      .bind(body.vertical, today)
      .all<{ id: string; item_channel_id: string }>();
    for (const o of old) {
      await guild.move(o.item_channel_id, await guild.categoryWithRoom(v.archive)).catch(() => undefined);
      await env.DB.prepare("UPDATE drop_item SET archived = 1 WHERE id = ?").bind(o.id).run();
      out.archived++;
      ops++;
    }
  }

  // Tarjetas ya publicadas que con las reglas actuales no son rentables (p. ej. BAPE, 4.5): se retiran.
  if (!paused) {
    const { results: posted } = await env.DB.prepare("SELECT id, json, channel_id, message_id, item_channel_id FROM drop_item WHERE vertical = ? AND archived = 0").bind(body.vertical).all<{
      id: string;
      json: string;
      channel_id: string | null;
      message_id: string | null;
      item_channel_id: string | null;
    }>();
    for (const p of posted) {
      if (isProfitable(JSON.parse(p.json) as Drop)) continue;
      if (p.channel_id && p.message_id) await discordFetch(env, "DELETE", `/channels/${p.channel_id}/messages/${p.message_id}`);
      if (p.item_channel_id) await guild.remove(p.item_channel_id).catch(() => undefined);
      await env.DB.prepare("DELETE FROM drop_item WHERE id = ?").bind(p.id).run();
      out.removed++;
    }
  }

  const items = (body.items ?? []).filter((d) => d.vertical === body.vertical && isUpcoming(d, now) && isProfitable(d)).slice(0, 40);
  out.skipped = (body.items?.length ?? 0) - items.length;
  const releases = paused ? undefined : await guild.byName(v.releases);
  for (const d of items) {
    const row = await env.DB.prepare("SELECT hash, channel_id, message_id, item_channel_id, item_message_id FROM drop_item WHERE id = ?").bind(d.id).first<Row>();
    out.kept++;
    const risk = dropRisk(d);
    let itemChannel = row?.item_channel_id ?? null;
    const card = renderDropCard(d, itemChannel);
    const hash = stableHash(JSON.stringify(card));
    if (row?.hash === hash && row.message_id && row.item_message_id) continue;
    if (paused || !releases || ops >= MAX_DISCORD) {
      // Sin canal o sin cupo: se guarda sin hash para publicarlo en la próxima pasada.
      await env.DB.prepare(
        "INSERT INTO drop_item (id, vertical, json, hash, drop_date, updated_at) VALUES (?, ?, ?, '', ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json, hash = '', drop_date = excluded.drop_date, updated_at = excluded.updated_at",
      )
        .bind(d.id, d.vertical, JSON.stringify(d), d.date, now.toISOString())
        .run();
      continue;
    }
    // Canal propio del drop, con su tarjeta (enlazada a sí mismo).
    if (!itemChannel) {
      itemChannel = await guild.createText(koyraxChannelName(d.name, risk, d.date ? `${d.date}T12:00:00Z` : null), await guild.categoryWithRoom(v.category), `${d.name} · Koyrax ${body.vertical}`);
      ops++;
    }
    const finalCard = renderDropCard(d, itemChannel);
    const finalHash = stableHash(JSON.stringify(finalCard));
    const payload = { content: "", embeds: [finalCard], allowed_mentions: { parse: [] } };
    const upsert = async (channelId: string, messageId: string | null, extra: object = {}): Promise<string | null> => {
      ops++;
      if (messageId) {
        const r = await discordFetch(env, "PATCH", `/channels/${channelId}/messages/${messageId}`, payload);
        if (r.ok) {
          out.edited++;
          return messageId;
        }
        if (r.status !== 404) return messageId;
      }
      const r = await discordFetch(env, "POST", `/channels/${channelId}/messages`, { ...payload, ...extra });
      if (!r.ok) return null;
      out.posted++;
      return ((await r.json()) as { id: string }).id;
    };
    const itemMessage = await upsert(itemChannel, row?.item_message_id ?? null);
    // En releases, la primera vez con mención al rol de la vertical (solo si es 🟢 o 🟢🟡).
    const mention = !row?.message_id && risk <= 2.5 ? (await guild.rolesNamed([v.role])).map((id) => `<@&${id}>`).join(" ") : "";
    const releaseMessage = await upsert(row?.channel_id ?? releases.id, row?.message_id ?? null, mention ? { content: mention, allowed_mentions: { parse: ["roles"] } } : {});
    await env.DB.prepare(
      `INSERT INTO drop_item (id, vertical, json, hash, channel_id, message_id, item_channel_id, item_message_id, drop_date, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET json = excluded.json, hash = excluded.hash, channel_id = excluded.channel_id, message_id = excluded.message_id,
         item_channel_id = excluded.item_channel_id, item_message_id = excluded.item_message_id, drop_date = excluded.drop_date, updated_at = excluded.updated_at`,
    )
      .bind(d.id, d.vertical, JSON.stringify(d), releaseMessage && itemMessage ? finalHash : "", releases.id, releaseMessage, itemChannel, itemMessage, d.date, now.toISOString())
      .run();
  }
  return out;
}
