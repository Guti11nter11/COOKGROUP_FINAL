import { formatHHmm, MADRID } from "@gira/core";
import { loadSlots } from "./calendar";
import type { Env } from "./env";
import { assistantMode, sendReply, setAssistantMode } from "./assistant";
import { superviseGateway } from "./gateway";
import { inboxToken } from "./inbox";
import { addLnPage } from "./livenation";

const GMAIL_SCRIPT = "https://github.com/Guti11nter11/COOKGROUP_FINAL/blob/claude/vigilant-euler-pkmop0/tools/gmail/gira-gmail.gs";

/**
 * Comandos de Discord (/seguir, /dejar, /proximas, /gira, /registro, /gmail, /livenation). Discord firma cada petición con Ed25519;
 * sin firma válida se responde 401 (Discord lo exige para aceptar la URL de interacciones).
 */
const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

export async function verifyDiscord(env: Env, req: Request, body: string): Promise<boolean> {
  const sig = req.headers.get("x-signature-ed25519");
  const ts = req.headers.get("x-signature-timestamp");
  if (!sig || !ts || !env.DISCORD_PUBLIC_KEY) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(env.DISCORD_PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
  } catch {
    return false;
  }
}

type Interaction = {
  type: number;
  member?: { permissions?: string; user?: { id: string } };
  user?: { id: string };
  data?: { name: string; custom_id?: string; options?: { name: string; value: string }[] };
};

/** Solo el propietario (OWNER_DISCORD_ID); sin ese secret, un administrador del servidor. */
function isOwner(env: Env, i: Interaction): boolean {
  const id = i.member?.user?.id ?? i.user?.id;
  if (env.OWNER_DISCORD_ID) return id === env.OWNER_DISCORD_ID;
  return (BigInt(i.member?.permissions ?? "0") & 8n) === 8n;
}

/** Botones del modo sombra: «Send» publica el borrador como respuesta; «Skip» lo descarta. */
async function handleAssistantButton(env: Env, i: Interaction): Promise<Response> {
  const [, action, id] = (i.data?.custom_id ?? "").split(":");
  if (!isOwner(env, i)) return reply("Only the owner can do that.");
  const d = await env.DB.prepare("SELECT channel_id, message_id, text FROM assistant_draft WHERE id = ?").bind(id).first<{ channel_id: string; message_id: string; text: string }>();
  if (!d) return Response.json({ type: 7, data: { content: "⌛ Draft expired.", components: [] } });
  await env.DB.prepare("DELETE FROM assistant_draft WHERE id = ?").bind(id).run();
  if (action !== "send") return Response.json({ type: 7, data: { content: `⏭️ Skipped.\n>>> ${d.text}`, components: [], allowed_mentions: { parse: [] } } });
  const ok = await sendReply(env, d.channel_id, d.message_id, d.text);
  return Response.json({ type: 7, data: { content: `${ok ? "✅ Sent" : "⚠️ Could not send"} in <#${d.channel_id}>.\n>>> ${d.text}`, components: [], allowed_mentions: { parse: [] } } });
}
const reply = (content: string) => Response.json({ type: 4, data: { content, flags: 64 | 4, allowed_mentions: { parse: [] } } });

/** Busca una entidad en Ticketmaster (atracciones) y devuelve la que mejor encaja con el nombre. */
async function findAttraction(env: Env, name: string): Promise<{ id: string; name: string; segment?: string } | null> {
  const url = `https://app.ticketmaster.com/discovery/v2/attractions.json?keyword=${encodeURIComponent(name)}&size=10&apikey=${env.TICKETMASTER_API_KEY}`;
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) return null;
  const items = (((await res.json()) as { _embedded?: { attractions?: { id: string; name: string; upcomingEvents?: { _total?: number }; classifications?: { segment?: { name?: string } }[] }[] } })._embedded?.attractions ?? []);
  const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const exact = items.filter((a) => fold(a.name) === fold(name));
  const pool = exact.length ? exact : items;
  const best = pool.sort((a, b) => (b.upcomingEvents?._total ?? 0) - (a.upcomingEvents?._total ?? 0))[0];
  return best ? { id: best.id, name: best.name, segment: best.classifications?.[0]?.segment?.name } : null;
}

export async function handleInteraction(env: Env, raw: string, now: Date): Promise<Response> {
  const i = JSON.parse(raw) as Interaction;
  if (i.type === 1) return Response.json({ type: 1 }); // PING
  if (i.type === 3 && i.data?.custom_id?.startsWith("asst:")) return handleAssistantButton(env, i);
  if (i.type !== 2 || !i.data) return reply("I do not understand that action.");
  // Comandos en inglés; los nombres de antes (GIRA, en español) siguen valiendo hasta que se registren los nuevos.
  const OLD: Record<string, string> = { proximas: "upcoming", gira: "tour", seguir: "follow", dejar: "unfollow", registro: "signup", artista: "artist", texto: "text" };
  const cmd = OLD[i.data.name] ?? i.data.name;
  const opt = (n: string) => i.data!.options?.find((o) => (OLD[o.name] ?? o.name) === n)?.value?.trim() ?? "";

  if (cmd === "upcoming") {
    const slots = (await loadSlots(env, now)).slice(0, 12);
    if (!slots.length) return reply("No presales or sales in sight right now.");
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: MADRID, weekday: "short", day: "numeric", month: "short" });
    return reply(
      ["**Upcoming sales** (Madrid time)", ...slots.map((s) => `\`${day.format(new Date(s.startsAt))} ${formatHHmm(s.startsAt, MADRID)}\` **${s.artist}** · ${s.label}${s.channelId ? ` → <#${s.channelId}>` : ""}`)].join("\n"),
    );
  }

  if (cmd === "tour") {
    const name = opt("artist");
    const row = await env.DB.prepare(
      "SELECT a.name, h.channel_id, h.status FROM artist a LEFT JOIN sheet h ON h.artist_id = a.id WHERE lower(a.name) = lower(?) LIMIT 1",
    )
      .bind(name)
      .first<{ name: string; channel_id: string | null; status: string | null }>();
    if (!row) return reply(`I do not follow «${name}». Use \`/follow\` to add it.`);
    if (row.status === "active" && row.channel_id) return reply(`**${row.name}** → <#${row.channel_id}>`);
    return reply(`**${row.name}**: no upcoming presales or sales right now. I will let you know as soon as there are.`);
  }

  if (cmd === "follow") {
    const name = opt("artist");
    if (name.length < 2) return reply("Type the artist or event name.");
    const a = await findAttraction(env, name);
    if (!a) return reply(`I cannot find «${name}» on Ticketmaster. Try the exact name.`);
    const id = `a_${a.id}`;
    const iso = now.toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO artist (id, name, tm_attraction_id) VALUES (?, ?, ?)").bind(id, a.name, a.id),
      // ⭐⭐⭐: barrido por API cada pocos minutos; ya arrancado para que avise de lo accionable desde ya.
      env.DB.prepare(
        "INSERT INTO follow (artist_id, tier, bootstrapped_at, feed_bootstrapped_at) VALUES (?, 3, ?, ?) ON CONFLICT (artist_id) DO UPDATE SET tier = 3, muted_until = NULL",
      ).bind(id, iso, iso),
    ]);
    return reply(`✅ Following **${a.name}**${a.segment ? ` (${a.segment})` : ""} as ⭐⭐⭐. It gets a channel as soon as there is an upcoming presale or sale.`);
  }

  if (cmd === "unfollow") {
    const name = opt("artist");
    const r = await env.DB.prepare("DELETE FROM follow WHERE artist_id IN (SELECT id FROM artist WHERE lower(name) = lower(?))").bind(name).run();
    return reply(r.meta.changes ? `Unfollowed **${name}**. Its channel is archived once its sales are over.` : `I was not following «${name}».`);
  }
  if (cmd === "signup") {
    const name = opt("artist");
    const url = opt("url");
    const label = (opt("text") || "Sign-up (added by hand)").slice(0, 60);
    if (!/^https:\/\/[^\s]+$/.test(url) || /queueittoken/i.test(url)) return reply("El enlace tiene que empezar por https:// (y nunca un pase de cola).");
    const a = await env.DB.prepare("SELECT id, name FROM artist WHERE lower(name) = lower(?) LIMIT 1").bind(name).first<{ id: string; name: string }>();
    if (!a) return reply(`No sigo a «${name}». Usa \`/seguir\` primero.`);
    const iso = now.toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO artist_signup_manual (artist_id, url, label, added_at) VALUES (?, ?, ?, ?) ON CONFLICT (artist_id, url) DO UPDATE SET label = excluded.label").bind(a.id, url, label, iso),
      env.DB.prepare("INSERT OR IGNORE INTO sheet_dirty (artist_id, since) VALUES (?, ?)").bind(a.id, iso),
    ]);
    return reply(`📝 Sign-up for **${a.name}** saved: ${label}. It shows in its channel on the next pass (a few minutes).`);
  }
  if (cmd === "livenation") {
    const url = opt("url").replace(/[?#].*$/, "");
    if (!(await addLnPage(env, url, now))) return reply("Pásame el enlace de la página del evento de Live Nation (p. ej. https://www.livenation.es/event/…-edp1708667).");
    return reply("🎟️ Done: Koyrax reads that page and the other tour dates 4 times a day; their presales (with time) go into the channel and the reminders.");
  }
  if (cmd === "assistant") {
    if (!isOwner(env, i)) return reply("Only the owner can change the assistant.");
    const mode = opt("mode");
    if (mode === "on" || mode === "shadow" || mode === "off") {
      await setAssistantMode(env, mode);
      await superviseGateway(env).catch(() => "error");
    }
    const now = await assistantMode(env);
    const paused = env.ASSISTANT_PAUSED === "1" ? " (ASSISTANT_PAUSED=1 keeps it stopped)" : "";
    return reply(`Assistant: **${now}**${paused}. Reads only GeneralCHAT mentions; max 20 replies/hour.`);
  }

  if (cmd === "gmail") {
    // Solo administradores (el propietario): la clave permite mandar correos al Worker. La respuesta es efímera.
    if (!i.member?.permissions || (BigInt(i.member.permissions) & 8n) === 0n) return reply("Only the server owner can use this command.");
    return reply(
      [
        "📬 **Connect your Gmail** (read-only; only you see this)",
        "1. Open <https://script.google.com> with the Gmail account you use for presale sign-ups → **New project**.",
        `2. Paste the script: <${GMAIL_SCRIPT}> (*Raw* button, copy all).`,
        "3. ⚙️ **Project settings → Script properties → Add**: `GIRA_TOKEN` =",
        `\`${await inboxToken(env)}\``,
        "4. At the top pick the `instalar` function → **Run** → accept the Google permissions (read Gmail and connect to Koyrax).",
        "From then on, every 5 min it reads your new presale emails and puts **one** code and **one** link per presale in the channel (🔐 Your access). Emails are not stored.",
        "-# Do not share this key. If you lose it, use /gmail again.",
      ].join("\n"),
    );
  }
  return reply("Unknown command.");
}

