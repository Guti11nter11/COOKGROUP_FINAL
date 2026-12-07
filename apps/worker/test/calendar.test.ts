import { env, fetchMock, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Show } from "@gira/core";
import { runCalendar } from "../src/calendar";

const GUILD = "1568641743853715516";
let posts: { path: string; body: { content: string; flags?: number; embeds?: unknown[] } }[] = [];

const show = (id: string, saleAt: string): Show => ({
  source: "ticketmaster", sourceId: id, name: "U2 - Tour 2027", attractionIds: ["K1"],
  venue: { tmId: `V${id}`, name: "Estadio", city: id === "1" ? "Sevilla" : "Barcelona", country: "ES", tz: "Europe/Madrid" },
  startsAt: "2027-05-10T19:00:00Z", localDate: "2027-05-10", status: "onsale", ticketLimit: null, url: `https://tm.example/${id}`, isPackage: false,
  sales: [{ kind: "artist", label: "Artist Presale", startsAt: saleAt, endsAt: null, url: null, orderRank: 20 }],
});

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  const ok = (data: unknown) => ({ statusCode: 200, data: JSON.stringify(data), responseOptions: { headers: { "content-type": "application/json" } } });
  const d = fetchMock.get("https://discord.com");
  d.intercept({ path: `/api/v10/guilds/${GUILD}/channels`, method: "GET" })
    .reply(() => ok([
      { id: "CAT", name: "📅 CALENDARIO", type: 4, parent_id: null },
      { id: "C_REC", name: "recordatorios", type: 0, parent_id: "CAT" },
      { id: "C_DAY", name: "daily-release", type: 0, parent_id: "CAT" },
      { id: "C_WEEK", name: "esta-semana", type: 0, parent_id: "CAT" },
    ]))
    .persist();
  d.intercept({ path: (p) => p.startsWith("/api/v10/channels/"), method: "POST" })
    .reply((o) => (posts.push({ path: o.path, body: JSON.parse(String(o.body)) }), ok({ id: `M${posts.length}` })))
    .persist();
  d.intercept({ path: (p) => p.startsWith("/api/v10/channels/"), method: "PATCH" }).reply(() => ok({})).persist();
  d.intercept({ path: `/api/v10/guilds/${GUILD}/roles`, method: "GET" })
    .reply(() => ok([{ id: "R_EU", name: "「🎟️」Tickets EU" }, { id: "R_US", name: "「🎫」Tickets USA" }]))
    .persist();
});

beforeEach(async () => {
  posts = [];
  const shows = [show("1", "2026-11-10T09:00:00Z"), show("2", "2026-11-10T09:00:00Z")];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO artist (id, name, tm_attraction_id) VALUES ('a1', 'U2', 'K1')"),
    env.DB.prepare("INSERT INTO sheet (artist_id, channel_id, updated_at) VALUES ('a1', 'CH_U2', 'x')"),
    ...shows.map((s) =>
      env.DB.prepare(
        `INSERT INTO show (source_id, show_key, artist_id, country, local_date, is_package, hash, snapshot_json, first_seen_at, updated_at)
         VALUES (?, ?, 'a1', 'ES', ?, 0, 'h', ?, 'x', 'x')`,
      ).bind(s.sourceId, `k${s.sourceId}`, s.localDate, JSON.stringify(s)),
    ),
  ]);
});

const at = (p: string) => posts.filter((x) => x.path === `/api/v10/channels/${p}/messages`);

describe("reloj de Koyrax", () => {
  it("1 h antes: un único recordatorio agrupado (las dos fechas) y que suena", async () => {
    await runCalendar(env, new Date("2026-11-10T08:05:00Z"));
    const rec = at("C_REC");
    expect(rec).toHaveLength(1);
    expect(rec[0]!.body.content).toContain("⏰ **In 1 hour** · <t:1794301200:F>\n• **U2** · Artist Presale");
    expect(rec[0]!.body.content).toContain("🇪🇸 Sevilla, 🇪🇸 Barcelona → <#CH_U2>");
    expect(rec[0]!.body.flags! & 4096).toBe(0); // suena (no silencioso)
    posts = [];
    await runCalendar(env, new Date("2026-11-10T08:10:00Z"));
    expect(at("C_REC")).toHaveLength(0);
  });

  it("varias preventas del mismo artista a la misma hora → un solo recordatorio", async () => {
    const extra = show("3", "2026-11-10T09:00:00Z");
    extra.sales[0]!.label = "Live Nation Presale";
    await env.DB.prepare(
      `INSERT INTO show (source_id, show_key, artist_id, country, local_date, is_package, hash, snapshot_json, first_seen_at, updated_at)
       VALUES ('3', 'k3', 'a1', 'ES', ?, 0, 'h', ?, 'x', 'x')`,
    ).bind(extra.localDate, JSON.stringify(extra)).run();
    await runCalendar(env, new Date("2026-11-10T08:05:00Z"));
    const rec = at("C_REC");
    expect(rec).toHaveLength(1);
    expect(rec[0]!.body.content).toContain("• **U2** · Artist Presale · Live Nation Presale ·");
  });

  it("daily a las 22:01 (una vez) con las ventas de mañana y la tarjeta de cada artista", async () => {
    await env.DB.prepare("UPDATE sheet SET card_json = ?").bind(JSON.stringify({ title: "U2 card", color: 0x0d85c9 })).run();
    await runCalendar(env, new Date("2026-11-09T20:02:00Z")); // 21:02 Madrid: aún no
    expect(at("C_DAY")).toHaveLength(0);
    await runCalendar(env, new Date("2026-11-09T21:02:00Z")); // 22:02 Madrid
    const day = at("C_DAY");
    expect(day[0]!.body.content).toMatch(/^<@&R_EU>\n# 🌙 Daily Release · Tuesday 10 November/);
    expect(day[0]!.body.content).toContain("`10:00` <#CH_U2>");
    expect(day[1]!.body.embeds).toEqual([{ title: "U2 card", color: 0x0d85c9 }]);
    posts = [];
    await runCalendar(env, new Date("2026-11-09T21:07:00Z"));
    expect(at("C_DAY")).toHaveLength(0);
    expect(at("C_WEEK")).toHaveLength(0); // el weekly solo sale los domingos
  });

  it("weekly: domingo a las 19:00, una vez, con los 7 días siguientes", async () => {
    await runCalendar(env, new Date("2026-11-08T18:02:00Z")); // domingo 19:02 Madrid
    expect(at("C_WEEK")).toHaveLength(1);
    expect(at("C_WEEK")[0]!.body.content).toContain("# 🗓️ Weekly · Monday 9 November");
    expect(at("C_WEEK")[0]!.body.content).toContain("`10:00` <#CH_U2>");
    posts = [];
    await runCalendar(env, new Date("2026-11-08T18:07:00Z"));
    expect(at("C_WEEK")).toHaveLength(0);
  });

  it("calendario .ics con token; sin token → 401", async () => {
    expect((await SELF.fetch("https://gira.test/calendar.ics?t=malo")).status).toBe(401);
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gira-ics:test-key"));
    const t = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
    const res = await SELF.fetch(`https://gira.test/calendar.ics?t=${t}`);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
  });
});
