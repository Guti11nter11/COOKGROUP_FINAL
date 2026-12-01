import { isProfitable, isUpcoming, renderDropCard, stableHash, type Drop, type Vertical } from "@gira/core";
import { discordFetch } from "./discord-client";
import { Guild } from "./sheets";
import type { Env } from "./env";

export interface DropsInput {
  vertical: Vertical;
  items: Drop[];
}

/** Canal de cada vertical (clave del layout). */
const CHANNEL: Record<Vertical, string> = { sneakers: "releases-sneakers", collectibles: "releases-collectibles" };
const MAX_DISCORD = 8;

/**
 * Drops leídos por el trabajo de Actions: solo los rentables y por llegar. Cada uno tiene una tarjeta de
 * Koyrax en su canal de releases; si cambian sus datos (fecha, precio, reventa) se edita en su sitio.
 */
export async function ingestDrops(env: Env, body: DropsInput, now: Date): Promise<{ kept: number; posted: number; edited: number; skipped: number }> {
  const out = { kept: 0, posted: 0, edited: 0, skipped: 0 };
  if (!body?.items?.length || !CHANNEL[body.vertical]) return out;
  const items = body.items.filter((d) => d.vertical === body.vertical && isUpcoming(d, now) && isProfitable(d)).slice(0, 40);
  out.skipped = body.items.length - items.length;
  const channel = env.DELIVERY_PAUSED === "1" ? undefined : await new Guild(env).byName(CHANNEL[body.vertical]);
  let ops = 0;
  for (const d of items) {
    const card = renderDropCard(d);
    const hash = stableHash(JSON.stringify(card));
    const row = await env.DB.prepare("SELECT hash, channel_id, message_id FROM drop_item WHERE id = ?").bind(d.id).first<{ hash: string; channel_id: string | null; message_id: string | null }>();
    out.kept++;
    if (row?.hash === hash && row.message_id) continue;
    let channelId = row?.channel_id ?? null;
    let messageId = row?.message_id ?? null;
    if (channel && ops < MAX_DISCORD) {
      const payload = { content: "", embeds: [card], allowed_mentions: { parse: [] } };
      if (messageId && channelId) {
        ops++;
        const r = await discordFetch(env, "PATCH", `/channels/${channelId}/messages/${messageId}`, payload);
        if (r.ok) out.edited++;
        else if (r.status === 404) messageId = null;
        else continue;
      }
      if (!messageId) {
        ops++;
        const r = await discordFetch(env, "POST", `/channels/${channel.id}/messages`, payload);
        if (!r.ok) continue;
        messageId = ((await r.json()) as { id: string }).id;
        channelId = channel.id;
        out.posted++;
      }
    } else if (!messageId) {
      // Sin canal o sin cupo: se guarda sin hash para publicarlo en la próxima pasada.
      await env.DB.prepare(
        "INSERT INTO drop_item (id, vertical, json, hash, drop_date, updated_at) VALUES (?, ?, ?, '', ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json, drop_date = excluded.drop_date, updated_at = excluded.updated_at",
      )
        .bind(d.id, d.vertical, JSON.stringify(d), d.date, now.toISOString())
        .run();
      continue;
    }
    await env.DB.prepare(
      `INSERT INTO drop_item (id, vertical, json, hash, channel_id, message_id, drop_date, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET json = excluded.json, hash = excluded.hash, channel_id = excluded.channel_id, message_id = excluded.message_id,
         drop_date = excluded.drop_date, updated_at = excluded.updated_at`,
    )
      .bind(d.id, d.vertical, JSON.stringify(d), hash, channelId, messageId, d.date, now.toISOString())
      .run();
  }
  return out;
}
