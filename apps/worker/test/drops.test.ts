import { env, fetchMock } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import type { Drop } from "@gira/core";
import { ingestDrops } from "../src/drops";

const GUILD = "1568641743853715516";
const NOW = new Date("2026-12-01T12:00:00Z");
const calls: { method: string; path: string; body: any }[] = [];

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  const ok = (data: unknown) => ({ statusCode: 200, data: JSON.stringify(data), responseOptions: { headers: { "content-type": "application/json" } } });
  const d = fetchMock.get("https://discord.com");
  d.intercept({ path: `/api/v10/guilds/${GUILD}/channels`, method: "GET" })
    .reply(() => ok([{ id: "CAT_SNK", name: "👟 SNEAKERS", type: 4, parent_id: null }, { id: "C_SNK", name: "releases-sneakers", type: 0, parent_id: "CAT_SNK" }]))
    .persist();
  d.intercept({ path: `/api/v10/guilds/${GUILD}/channels`, method: "POST" })
    .reply((o) => (calls.push({ method: "CREATE", path: o.path, body: JSON.parse(String(o.body)) }), ok({ id: "C_ITEM" })))
    .persist();
  d.intercept({ path: `/api/v10/guilds/${GUILD}/roles`, method: "GET" })
    .reply(() => ok([{ id: "R_SNK", name: "「​👟​」Sneakers" }]))
    .persist();
  d.intercept({ path: (p) => p.startsWith("/api/v10/channels/"), method: "DELETE" }).reply(() => ({ statusCode: 204, data: "" })).persist();
  for (const method of ["POST", "PATCH"]) {
    d.intercept({ path: (p) => p.startsWith("/api/v10/channels/"), method })
      .reply((o) => (calls.push({ method, path: o.path, body: JSON.parse(String(o.body)) }), ok({ id: `M${calls.length}` })))
      .persist();
  }
});

const ts: Drop = {
  id: "sneakers:DM7866-202", vertical: "sneakers", name: "Travis Scott x Air Jordan 1 Low", date: "2026-12-12", sku: "DM7866-202",
  retail: { amount: 150, currency: "USD" }, collab: "Travis Scott", links: [], source: "https://sneakernews.example/ts",
};
const plain: Drop = { ...ts, id: "sneakers:IO8205-300", name: "Nike LeBron 24", sku: "IO8205-300", collab: null };
const past: Drop = { ...ts, id: "sneakers:OLD", date: "2026-11-20" };

describe("drops de sneakers", () => {
  it("solo lo rentable y por llegar: canal propio «🟢🟡「12-12」…» con la tarjeta, y en releases con mención al rol; luego edita en su sitio", async () => {
    const r = await ingestDrops(env, { vertical: "sneakers", items: [ts, plain, past] }, NOW);
    expect(r).toMatchObject({ kept: 1, posted: 2, skipped: 2 });
    const created = calls.filter((c) => c.method === "CREATE");
    expect(created).toHaveLength(1);
    expect(created[0]!.body).toMatchObject({ name: "🟢🟡「12-12」travis-scott-x-air-jordan-1-low", parent_id: "CAT_SNK" });
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((p) => p.path)).toEqual(["/api/v10/channels/C_ITEM/messages", "/api/v10/channels/C_SNK/messages"]);
    expect(posts[0]!.body.embeds[0].description).toContain("<#C_ITEM>");
    expect(posts[0]!.body.embeds[0].description).toContain("**SKU:** DM7866-202");
    expect(posts[1]!.body.content).toBe("<@&R_SNK>");
    expect(posts[1]!.body.embeds[0]).toMatchObject({ color: 0x0d85c9, footer: { text: "Koyrax Community" } });

    calls.length = 0;
    await ingestDrops(env, { vertical: "sneakers", items: [ts] }, NOW);
    expect(calls).toEqual([]);

    await ingestDrops(env, { vertical: "sneakers", items: [{ ...ts, resale: { low: 300, high: 400, source: "StockX" } }] }, NOW);
    expect(calls.map((c) => c.method)).toEqual(["PATCH", "PATCH"]);
    expect(calls[1]!.body.embeds[0].description).toContain("**Resell Price:** $300 - $400 (x2 - 2.7)");
  });

  it("retira la tarjeta de un drop que ya no es rentable (BAPE)", async () => {
    const bape: Drop = { ...ts, id: "sneakers:bape", name: "BAPE Baby Milo", sku: null, collab: "BAPE" };
    await env.DB.prepare("INSERT INTO drop_item (id, vertical, json, hash, channel_id, message_id, updated_at) VALUES ('sneakers:bape', 'sneakers', ?, 'h', 'C_SNK', 'M_OLD', 'x')").bind(JSON.stringify(bape)).run();
    const r = await ingestDrops(env, { vertical: "sneakers", items: [] }, NOW);
    expect(r.removed).toBe(1);
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM drop_item").first()).toEqual({ n: 0 });
  });
});
