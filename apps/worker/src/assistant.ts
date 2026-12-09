import {
  ASSISTANT_LIMITS,
  ASSISTANT_OWNER_CHANNEL,
  assistantPrompt,
  canReply,
  cleanQuestion,
  fallbackReply,
  findMentioned,
  isGrounded,
  KOYRAX_FAQ,
  parseMode,
  sanitizeReply,
  type AssistantMode,
  type GatewayMessage,
} from "@gira/core";
import { askJson } from "./ai";
import { loadSlots } from "./calendar";
import { discordFetch } from "./discord-client";
import type { Env } from "./env";

/**
 * Asistente de comunidad (fase 1: menciones en el chat general). Solo números en los logs: nunca
 * texto, autor ni ids de usuario. Ver docs/plan/22-asistente.md.
 */

export async function assistantMode(env: Env): Promise<AssistantMode> {
  if (env.ASSISTANT_PAUSED === "1" || env.DELIVERY_PAUSED === "1") return "off";
  const r = await env.DB.prepare("SELECT value FROM setting WHERE key = 'assistant'").first<{ value: string }>();
  return parseMode(r?.value);
}

export async function setAssistantMode(env: Env, mode: AssistantMode): Promise<void> {
  await env.DB.prepare("INSERT INTO setting (key, value) VALUES ('assistant', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(mode).run();
}

/** Hash del usuario (HMAC con el token del bot): sirve para los límites sin guardar su id. */
export async function userHash(env: Env, userId: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`assistant:${env.DISCORD_BOT_TOKEN}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(userId)));
  return [...sig.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** Hechos de D1 sobre lo que se pregunta: artistas con ficha activa y drops vigentes. */
export async function loadFacts(env: Env, question: string, now: Date): Promise<string[]> {
  const facts: string[] = [];
  const { results: artists } = await env.DB.prepare(
    "SELECT a.id, a.name, h.channel_id FROM artist a JOIN sheet h ON h.artist_id = a.id AND h.status = 'active'",
  ).all<{ id: string; name: string; channel_id: string | null }>();
  const hit = new Set(findMentioned(question, artists.map((a) => a.name)));
  const wantsUpcoming = /\b(next|upcoming|soon|this week|today|tomorrow)\b/i.test(question);
  if (hit.size || wantsUpcoming) {
    const slots = await loadSlots(env, now);
    const seen = new Set<string>();
    for (const a of artists.filter((x) => hit.has(x.name) && !seen.has(x.id) && seen.add(x.id)).slice(0, 3)) {
      const mine = slots.filter((s) => s.artistId === a.id).slice(0, 3);
      const where = a.channel_id ? ` Channel: <#${a.channel_id}>.` : "";
      facts.push(
        mine.length
          ? `${a.name}: ${mine.map((s) => `${s.label} <t:${unix(s.startsAt)}:f>`).join("; ")}.${where}`
          : `${a.name}: no upcoming sale times known yet.${where}`,
      );
    }
    if (!hit.size && wantsUpcoming) {
      for (const s of slots.slice(0, 5)) facts.push(`${s.artist}: ${s.label} <t:${unix(s.startsAt)}:f>${s.channelId ? ` in <#${s.channelId}>` : ""}.`);
    }
  }
  const today = now.toISOString().slice(0, 10);
  const { results: drops } = await env.DB.prepare(
    "SELECT json, COALESCE(item_channel_id, channel_id) AS ch FROM drop_item WHERE archived = 0 AND (drop_date IS NULL OR drop_date >= ?)",
  )
    .bind(today)
    .all<{ json: string; ch: string | null }>();
  const parsed = drops.map((d) => ({ d: JSON.parse(d.json) as { name: string; vertical: string; date: string | null; when?: string | null; retail?: { amount: number; currency: string } | null }, ch: d.ch }));
  const dropHit = new Set(findMentioned(question, parsed.map((p) => p.d.name)));
  for (const p of parsed.filter((x) => dropHit.has(x.d.name)).slice(0, 3)) {
    const when = p.d.date ?? p.d.when ?? "date not confirmed";
    const retail = p.d.retail ? `, retail ${p.d.retail.amount} ${p.d.retail.currency}` : "";
    facts.push(`${p.d.name} (${p.d.vertical}): drop ${when}${retail}.${p.ch ? ` Channel: <#${p.ch}>.` : ""}`);
  }
  return facts;
}

/** Redacta la respuesta: IA con los hechos y, si falla o inventa, la plantilla. */
export async function draftReply(env: Env, question: string, facts: string[], context: { role: "user" | "bot"; text: string }[]): Promise<{ text: string; ai: boolean }> {
  const out = await askJson<{ reply?: string }>(env, assistantPrompt(question, facts, context)).catch(() => null);
  const text = out?.reply ? sanitizeReply(out.reply) : "";
  if (text && isGrounded(text, [...KOYRAX_FAQ, ...facts, question])) return { text, ai: true };
  return { text: fallbackReply(facts), ai: false };
}

export type AssistantResult = "off" | "limited" | "replied" | "drafted" | "error";

export async function handleAssistantMessage(env: Env, m: GatewayMessage, botId: string, now = Date.now()): Promise<AssistantResult> {
  const mode = await assistantMode(env);
  if (mode === "off") return "off";
  const user = await userHash(env, m.author.id);
  await purgeAssistant(env, now);
  const { results: recent } = await env.DB.prepare("SELECT at, user_hash AS user FROM assistant_reply WHERE at > ?").bind(now - 3600_000).all<{ at: number; user: string }>();
  if (!canReply(recent, user, now)) return "limited";

  const question = cleanQuestion(m.content, botId);
  const { results: ctx } = await env.DB.prepare("SELECT role, text FROM assistant_turn WHERE channel_id = ? AND user_hash = ? AND at > ? ORDER BY at DESC LIMIT 6")
    .bind(m.channel_id, user, now - ASSISTANT_LIMITS.contextTtlMs)
    .all<{ role: "user" | "bot"; text: string }>();
  const facts = await loadFacts(env, question, new Date(now));
  const { text } = await draftReply(env, question, facts, ctx.reverse());

  await env.DB.prepare("INSERT INTO assistant_reply (at, user_hash) VALUES (?, ?)").bind(now, user).run();
  if (mode === "shadow") {
    const id = crypto.randomUUID().slice(0, 8);
    await env.DB.prepare("INSERT INTO assistant_draft (id, channel_id, message_id, user_hash, text, at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, m.channel_id, m.id, user, text, now).run();
    const res = await discordFetch(env, "POST", `/channels/${ASSISTANT_OWNER_CHANNEL}/messages`, {
      content: `🕵️ **Shadow mode** — question in <#${m.channel_id}> (https://discord.com/channels/${m.guild_id}/${m.channel_id}/${m.id})\n**Would reply:**\n>>> ${text}`,
      allowed_mentions: { parse: [] },
      components: [{ type: 1, components: [
        { type: 2, style: 3, label: "Send", custom_id: `asst:send:${id}` },
        { type: 2, style: 2, label: "Skip", custom_id: `asst:skip:${id}` },
      ] }],
    });
    return res.ok ? "drafted" : "error";
  }
  const ok = await sendReply(env, m.channel_id, m.id, text);
  if (ok) {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO assistant_turn (channel_id, user_hash, role, text, at) VALUES (?, ?, 'user', ?, ?)").bind(m.channel_id, user, question.slice(0, 300), now),
      env.DB.prepare("INSERT INTO assistant_turn (channel_id, user_hash, role, text, at) VALUES (?, ?, 'bot', ?, ?)").bind(m.channel_id, user, text.slice(0, 300), now),
    ]);
  }
  return ok ? "replied" : "error";
}

export async function sendReply(env: Env, channelId: string, messageId: string, text: string): Promise<boolean> {
  const res = await discordFetch(env, "POST", `/channels/${channelId}/messages`, {
    content: text,
    message_reference: { message_id: messageId, fail_if_not_exists: false },
    allowed_mentions: { parse: [], replied_user: true },
  });
  return res.ok;
}

/** Borrado de lo caducado (contexto 30 min, contadores 1 h, borradores 48 h). */
export async function purgeAssistant(env: Env, now = Date.now()): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM assistant_turn WHERE at < ?").bind(now - ASSISTANT_LIMITS.contextTtlMs),
    env.DB.prepare("DELETE FROM assistant_reply WHERE at < ?").bind(now - 3600_000),
    env.DB.prepare("DELETE FROM assistant_draft WHERE at < ?").bind(now - ASSISTANT_LIMITS.draftTtlMs),
  ]);
}
