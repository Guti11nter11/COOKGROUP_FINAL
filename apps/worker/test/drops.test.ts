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
    .reply(() => ok([{ id: "C_SNK", name: "releases-sneakers", type: 0, parent_id: null }]))
    .persist();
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
  it("publica solo lo rentable y por llegar; sin cambios no toca Discord; con cambios edita la tarjeta", async () => {
    const r = await ingestDrops(env, { vertical: "sneakers", items: [ts, plain, past] }, NOW);
    expect(r).toMatchObject({ kept: 1, posted: 1, skipped: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/api/v10/channels/C_SNK/messages");
    expect(calls[0]!.body.embeds[0]).toMatchObject({ color: 0x0d85c9, footer: { text: "Koyrax Community" } });
    expect(calls[0]!.body.embeds[0].description).toContain("**SKU:** DM7866-202");

    await ingestDrops(env, { vertical: "sneakers", items: [ts] }, NOW);
    expect(calls).toHaveLength(1);

    await ingestDrops(env, { vertical: "sneakers", items: [{ ...ts, resale: { low: 300, high: 400, source: "StockX" } }] }, NOW);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.method).toBe("PATCH");
    expect(calls[1]!.body.embeds[0].description).toContain("**Resell Price:** $300 - $400 (x2 - 2.7)");
  });
});
