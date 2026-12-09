import { env, fetchMock } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { GatewayMessage } from "@gira/core";
import { handleAssistantMessage, setAssistantMode } from "../src/assistant";
import { handleInteraction } from "../src/interactions";
import type { Env } from "../src/env";

const BOT = "999";
const GENERAL = "1394564498244894781";
const OWNER_CH = "1393605492722368693";
const posts: { path: string; body: { content: string; components?: unknown[]; message_reference?: unknown; allowed_mentions?: unknown } }[] = [];
const E = env as unknown as Env;

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get("https://discord.com")
    .intercept({ path: (p) => p.startsWith("/api/v10/channels/"), method: "POST" })
    .reply((o) => (posts.push({ path: o.path, body: JSON.parse(String(o.body)) }), { statusCode: 200, data: JSON.stringify({ id: "M" }), responseOptions: { headers: { "content-type": "application/json" } } }))
    .persist();
});

beforeEach(async () => {
  posts.length = 0;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO artist (id, name, tm_attraction_id) VALUES ('a1', 'U2', 'K1')"),
    env.DB.prepare("INSERT INTO sheet (artist_id, channel_id, updated_at) VALUES ('a1', 'CH_U2', 'x')"),
  ]);
});

const msg = (content: string, author = "u1", id = "m1"): GatewayMessage => ({
  id, channel_id: GENERAL, guild_id: E.DISCORD_GUILD_ID, content, author: { id: author }, mentions: [{ id: BOT }],
});

describe("asistente en el Worker", () => {
  it("apagado por defecto: no lee ni publica nada", async () => {
    expect(await handleAssistantMessage(E, msg(`<@${BOT}> U2?`), BOT)).toBe("off");
    expect(posts).toHaveLength(0);
  });

  it("modo sombra: borrador con datos de D1 al canal privado, nada en el chat; «Send» lo publica", async () => {
    await setAssistantMode(E, "shadow");
    expect(await handleAssistantMessage(E, msg(`<@${BOT}> any news on U2 tickets?`), BOT)).toBe("drafted");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.path).toBe(`/api/v10/channels/${OWNER_CH}/messages`);
    expect(posts[0]!.body.content).toContain("U2: no upcoming sale times known yet. Channel: <#CH_U2>.");
    const draft = await env.DB.prepare("SELECT id, text FROM assistant_draft").first<{ id: string; text: string }>();
    // El texto del usuario no se guarda: solo el borrador del bot y un hash.
    expect(draft?.text).not.toContain("any news");

    const press = (user: string, action = "send") =>
      handleInteraction(E, JSON.stringify({ type: 3, member: { user: { id: user }, permissions: "0" }, data: { custom_id: `asst:${action}:${draft!.id}` } }), new Date());
    E.OWNER_DISCORD_ID = "OWNER";
    expect(((await (await press("intruso")).json()) as { data: { content: string } }).data.content).toContain("Only the owner");
    const r = (await (await press("OWNER")).json()) as { type: number; data: { content: string } };
    expect(r.type).toBe(7);
    expect(r.data.content).toContain("✅ Sent");
    expect(posts[1]!.path).toBe(`/api/v10/channels/${GENERAL}/messages`);
    expect(posts[1]!.body.message_reference).toMatchObject({ message_id: "m1" });
    expect(posts[1]!.body.allowed_mentions).toMatchObject({ parse: [] });
    delete E.OWNER_DISCORD_ID;
  });

  it("modo on: contesta en el hilo y respeta el límite por usuario", async () => {
    await setAssistantMode(E, "on");
    const now = Date.now();
    expect(await handleAssistantMessage(E, msg(`<@${BOT}> U2?`), BOT, now)).toBe("replied");
    expect(posts[0]!.path).toBe(`/api/v10/channels/${GENERAL}/messages`);
    expect(await handleAssistantMessage(E, msg(`<@${BOT}> and U2 again?`), BOT, now + 5_000)).toBe("limited");
    expect(posts).toHaveLength(1);
    const turns = await env.DB.prepare("SELECT COUNT(*) AS n FROM assistant_turn").first<{ n: number }>();
    expect(turns?.n).toBe(2);
  });

  it("parada de emergencia ASSISTANT_PAUSED=1", async () => {
    await setAssistantMode(E, "on");
    E.ASSISTANT_PAUSED = "1";
    expect(await handleAssistantMessage(E, msg(`<@${BOT}> U2?`), BOT)).toBe("off");
    delete E.ASSISTANT_PAUSED;
  });

  it("/assistant: solo el propietario lo cambia", async () => {
    const cmd = (user: string, mode: string, permissions = "0") =>
      handleInteraction(E, JSON.stringify({ type: 2, member: { user: { id: user }, permissions }, data: { name: "assistant", options: [{ name: "mode", value: mode }] } }), new Date());
    E.OWNER_DISCORD_ID = "OWNER";
    expect(((await (await cmd("otro", "on", "8")).json()) as { data: { content: string } }).data.content).toContain("Only the owner");
    expect(((await (await cmd("OWNER", "shadow")).json()) as { data: { content: string } }).data.content).toContain("**shadow**");
    expect(((await (await cmd("OWNER", "status")).json()) as { data: { content: string } }).data.content).toContain("**shadow**");
    delete E.OWNER_DISCORD_ID;
  });
});
