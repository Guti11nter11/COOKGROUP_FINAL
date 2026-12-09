import { describe, expect, it } from "vitest";
import {
  assistantPrompt,
  canReply,
  cleanQuestion,
  fallbackReply,
  findMentioned,
  isGrounded,
  parseMode,
  sanitizeReply,
  shouldConsider,
  type GatewayMessage,
} from "../src/assistant";
import { GATEWAY_INTENTS, emptyGatewayState, gatewayStale, onGatewayPayload } from "../src/gateway";

const BOT = "999";
const GUILD = "1389332718483144796";
const msg = (o: Partial<GatewayMessage> = {}): GatewayMessage => ({
  id: "1",
  channel_id: "1394564498244894781",
  guild_id: GUILD,
  content: `<@${BOT}> when is the next sale?`,
  author: { id: "u1" },
  mentions: [{ id: BOT }],
  ...o,
});

describe("asistente: qué mensajes se miran", () => {
  it("mención en el chat general → sí", () => {
    expect(shouldConsider(msg(), { guildId: GUILD, botId: BOT })).toBe(true);
  });
  it("respuesta a un mensaje del bot → sí", () => {
    expect(shouldConsider(msg({ mentions: [], content: "thanks, and tomorrow?", referenced_message: { author: { id: BOT } } }), { guildId: GUILD, botId: BOT })).toBe(true);
  });
  it("sin mención, otro canal (marketplace), otro servidor, bots, webhooks o vacío → no", () => {
    const o = { guildId: GUILD, botId: BOT };
    expect(shouldConsider(msg({ mentions: [] }), o)).toBe(false);
    expect(shouldConsider(msg({ channel_id: "123" }), o)).toBe(false);
    expect(shouldConsider(msg({ guild_id: "1568641743853715516" }), o)).toBe(false);
    expect(shouldConsider(msg({ author: { id: "b", bot: true } }), o)).toBe(false);
    expect(shouldConsider(msg({ webhook_id: "w" }), o)).toBe(false);
    expect(shouldConsider(msg({ content: `<@${BOT}>` }), o)).toBe(false);
  });
  it("limpia la mención y @everyone", () => {
    expect(cleanQuestion(`<@!${BOT}> hey @everyone  roles?`, BOT)).toBe("hey roles?");
  });
  it("modo por defecto: off", () => {
    expect(parseMode(null)).toBe("off");
    expect(parseMode("shadow")).toBe("shadow");
    expect(parseMode("xx")).toBe("off");
  });
});

describe("asistente: límites", () => {
  const now = 10_000_000;
  it("20 por hora en total", () => {
    const recent = Array.from({ length: 20 }, (_, i) => ({ at: now - 100_000 - i * 1000, user: `u${i}` }));
    expect(canReply(recent, "nuevo", now)).toBe(false);
    expect(canReply(recent.slice(1), "nuevo", now)).toBe(true);
  });
  it("3 por usuario cada 10 min y 20 s entre respuestas", () => {
    expect(canReply([{ at: now - 5_000, user: "a" }], "a", now)).toBe(false);
    const three = [1, 2, 3].map((i) => ({ at: now - i * 60_000, user: "a" }));
    expect(canReply(three, "a", now)).toBe(false);
    expect(canReply(three.slice(1), "a", now)).toBe(true);
  });
});

describe("asistente: datos reales", () => {
  it("encuentra nombres conocidos como palabra completa", () => {
    expect(findMentioned("Any news on Bad Bunny tickets?", ["Bad Bunny", "Bunny", "U2", "Rosalía"])).toEqual(["Bad Bunny", "Bunny"]);
    expect(findMentioned("rosalia presale?", ["Rosalía"])).toEqual(["Rosalía"]);
  });
  it("rechaza cifras, enlaces o etiquetas que no estén en los hechos", () => {
    const facts = ["Bad Bunny: General sale <t:1797000000:f>, channel <#55>, from 79 EUR"];
    expect(isGrounded("General sale is <t:1797000000:f> in <#55>, from 79 EUR 🔥", facts)).toBe(true);
    expect(isGrounded("General sale on 12 December", facts)).toBe(false);
    expect(isGrounded("Check <#56>", facts)).toBe(false);
    expect(isGrounded("Go to https://evil.example", facts)).toBe(false);
  });
  it("el prompt lleva FAQ, hechos y pregunta; la respuesta nunca menciona a todos", () => {
    const p = assistantPrompt("roles?", ["X"], [{ role: "user", text: "hi" }]);
    expect(p).toContain("- X");
    expect(p).toContain("QUESTION: roles?");
    expect(p).toContain("Member: hi");
    expect(sanitizeReply("hi @everyone <@&12>")).toBe("hi");
    expect(fallbackReply([])).toContain("Not sure");
    expect(fallbackReply(["a"])).toContain("• a");
  });
});

describe("Gateway", () => {
  it("HELLO → latido + IDENTIFY con Message Content; READY guarda la sesión; RESUME al reconectar", () => {
    let s = emptyGatewayState();
    let step = onGatewayPayload({ op: 10, d: { heartbeat_interval: 41250 } }, s, "tok", 0);
    expect(step.send[1]).toMatchObject({ op: 2, d: { intents: GATEWAY_INTENTS, token: "Bot tok" } });
    expect(GATEWAY_INTENTS & (1 << 15)).toBeTruthy();
    step = onGatewayPayload({ op: 0, s: 1, t: "READY", d: { session_id: "S", resume_gateway_url: "wss://r", user: { id: BOT } } }, step.state, "tok", 1);
    s = step.state;
    expect(s).toMatchObject({ seq: 1, sessionId: "S", botId: BOT });
    expect(onGatewayPayload({ op: 10, d: { heartbeat_interval: 41250 } }, s, "tok", 2).send[1]).toMatchObject({ op: 6, d: { session_id: "S", seq: 1 } });
    expect(onGatewayPayload({ op: 9, d: false }, s, "tok", 3)).toMatchObject({ reconnect: "fresh", state: { sessionId: null, botId: BOT } });
    expect(onGatewayPayload({ op: 0, s: 2, t: "MESSAGE_CREATE", d: { id: "m" } }, s, "tok", 3).dispatch?.t).toBe("MESSAGE_CREATE");
  });
  it("sin ACK en 2,5 latidos → conexión muerta", () => {
    const s = { ...emptyGatewayState(), heartbeatMs: 40_000, lastAck: 0 };
    expect(gatewayStale(s, 90_000)).toBe(false);
    expect(gatewayStale(s, 101_000)).toBe(true);
  });
});
