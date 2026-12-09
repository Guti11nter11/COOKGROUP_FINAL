/**
 * Asistente de comunidad de Koyrax (diseño: docs/plan/22-asistente.md). Lógica pura: qué mensajes
 * se miran, límites, preguntas a la IA y comprobación de que la respuesta no inventa datos.
 * Nada de aquí registra texto ni autores.
 */

export type AssistantMode = "off" | "shadow" | "on";

/** Canales que el asistente lee (fase 1: solo el chat general de la comunidad). */
export const ASSISTANT_CHANNELS: readonly string[] = ["1394564498244894781"];
/** Canal privado del propietario: borradores del modo sombra. */
export const ASSISTANT_OWNER_CHANNEL = "1393605492722368693";

export const ASSISTANT_LIMITS = {
  perHour: 20,
  perUser10m: 3,
  userGapMs: 20_000,
  contextTtlMs: 30 * 60_000,
  draftTtlMs: 48 * 3600_000,
  maxQuestion: 500,
  maxReply: 600,
} as const;

export interface GatewayMessage {
  id: string;
  channel_id: string;
  guild_id?: string;
  content: string;
  author: { id: string; bot?: boolean; system?: boolean };
  webhook_id?: string;
  mentions?: { id: string }[];
  referenced_message?: { author?: { id: string } } | null;
}

export function parseMode(v: string | null | undefined): AssistantMode {
  return v === "on" || v === "shadow" ? v : "off";
}

/** Fase 1: solo menciones al bot o respuestas a un mensaje suyo, en los canales permitidos, de personas. */
export function shouldConsider(m: GatewayMessage, o: { guildId: string; botId: string; channels?: readonly string[] }): boolean {
  if (m.guild_id !== o.guildId) return false;
  if (!(o.channels ?? ASSISTANT_CHANNELS).includes(m.channel_id)) return false;
  if (m.author.bot || m.author.system || m.webhook_id || m.author.id === o.botId) return false;
  const mentioned = (m.mentions ?? []).some((u) => u.id === o.botId);
  const replyToBot = m.referenced_message?.author?.id === o.botId;
  return (mentioned || replyToBot) && cleanQuestion(m.content, o.botId).length > 0;
}

export function cleanQuestion(content: string, botId: string): string {
  return content
    .replace(new RegExp(`<@!?${botId}>`, "g"), " ")
    .replace(/@(everyone|here)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ASSISTANT_LIMITS.maxQuestion);
}

/** ¿Se puede contestar ya? `recent` = respuestas de la última hora (instante y usuario con hash). */
export function canReply(recent: { at: number; user: string }[], user: string, now: number): boolean {
  const hour = recent.filter((r) => now - r.at < 3600_000);
  if (hour.length >= ASSISTANT_LIMITS.perHour) return false;
  const mine = hour.filter((r) => r.user === user);
  if (mine.filter((r) => now - r.at < 600_000).length >= ASSISTANT_LIMITS.perUser10m) return false;
  return !mine.some((r) => now - r.at < ASSISTANT_LIMITS.userGapMs);
}

/** Nombres conocidos (artistas, drops) que aparecen en la pregunta, como palabra completa. */
export function findMentioned(question: string, names: string[]): string[] {
  const q = ` ${norm(question)} `;
  return [...new Set(names)].filter((n) => {
    const k = norm(n);
    return k.length >= 2 && q.includes(` ${k} `);
  });
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Lo que Koyrax es y cómo funciona (hechos fijos para la IA). */
export const KOYRAX_FAQ: readonly string[] = [
  "Koyrax is an info community for buying tickets, sneakers and collectibles to resell. It never buys for you and never skips queues.",
  "Tickets: every artist with sales coming has its own channel (🟢 profitable, 🟡 risky) in 🎟️ TICKETS EU, 🎫 TICKETS US - ASIA or ⚽ TICKETS FOOTBALL, with a card: presales, general sale time, limits, risk and resale prices.",
  "Sign-up links before a presale go to the Upcoming channel as REMEMBER TO SIGN UP posts.",
  "New tours are posted in the Releases channel of each vertical with a role ping.",
  "Reminders go out 1 hour and 10 minutes before each sale, and there is a daily summary at 22:00 Madrid time.",
  "Sneakers and collectibles: only drops worth it (top collabs or resale of at least 1.3x), each with its own channel and links.",
  "Roles: Tickets EU, Tickets USA, Tickets ASIA, Tickets Football, Sneakers, Lucky Collectibles and Groupbuy pick the pings you get. For help, open a ticket in the support channel.",
  "Slash commands: /upcoming (next sales), /tour <artist> (jump to the artist channel).",
];

export function assistantPrompt(question: string, facts: string[], context: { role: "user" | "bot"; text: string }[]): string {
  return [
    "You are Koyrax, a friendly member of the Koyrax Discord staff. Answer in English like a real person in a chat:",
    "warm, short (1-3 sentences), casual, no lists unless needed, at most one emoji, never say you are an AI or a bot unless asked.",
    "Use ONLY the facts below. Never invent dates, times, prices, links or promises. If the facts do not answer,",
    "say you do not have it yet and point to the right channel. Keep Discord tags like <#123> and <t:123:f> exactly as given.",
    "Never mention @everyone or @here. Do not give buying advice beyond the facts.",
    "",
    "FACTS:",
    ...[...KOYRAX_FAQ, ...facts].map((f) => `- ${f}`),
    ...(context.length ? ["", "RECENT CHAT (oldest first):", ...context.map((c) => `${c.role === "bot" ? "Koyrax" : "Member"}: ${c.text}`)] : []),
    "",
    `QUESTION: ${question}`,
    'Reply as JSON: {"reply": "..."}',
  ].join("\n");
}

/** Toda cifra, enlace o etiqueta de Discord de la respuesta tiene que estar en los hechos o en la pregunta. */
export function isGrounded(reply: string, sources: string[]): boolean {
  const pool = sources.join("\n");
  const urls = reply.match(/https?:\/\/[^\s)>\]]+/g) ?? [];
  if (urls.some((u) => !pool.includes(u.replace(/[.,!?]+$/, "")))) return false;
  const tags = reply.match(/<[#@&t!:][^>]*>/g) ?? [];
  if (tags.some((t) => !pool.includes(t))) return false;
  const rest = reply.replace(/https?:\/\/[^\s)>\]]+/g, " ").replace(/<[^>]*>/g, " ");
  const nums = rest.match(/\d+(?:[.,:]\d+)*/g) ?? [];
  return nums.every((n) => pool.includes(n));
}

export function sanitizeReply(text: string): string {
  return text.replace(/@(everyone|here)/g, "").replace(/<@&\d+>/g, "").trim().slice(0, ASSISTANT_LIMITS.maxReply);
}

/** Respuesta sin IA (si la IA falla o se inventa algo): los hechos tal cual. */
export function fallbackReply(facts: string[]): string {
  if (!facts.length) return "Not sure about that one yet 🤔 Check the Releases and Upcoming channels, or open a ticket and the team will help.";
  return sanitizeReply(["Here's what I have:", ...facts.slice(0, 3).map((f) => `• ${f}`)].join("\n"));
}
