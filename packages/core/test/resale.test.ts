import { describe, expect, it } from "vitest";
import { estimateResale, robustStats } from "../src/resale";

describe("reventa", () => {
  it("estadística robusta: descarta anuncios absurdos sin tope fijo", () => {
    const s = robustStats([200, 210, 220, 230, 240, 250, 260, 99999])!;
    expect(s.n).toBe(7);
    expect(s.median).toBe(230);
    expect(robustStats([1, 2])).toBeNull();
    // Una final cara: todo alto pero coherente → se conserva.
    expect(robustStats([9000, 10000, 11000, 12000, 13000])!.median).toBe(11000);
  });
  it("con mercado observado: rango alrededor del multiplicador real", () => {
    const r = estimateResale({ tier: 3, hot: false, dates: 5, countries: 2, observed: [2.0, 2.4], listings: 60 });
    expect(r).toMatchObject({ confidence: "alta" });
    expect(r.low).toBeGreaterThanOrEqual(1.6);
    expect(r.high).toBeLessThanOrEqual(3.0);
  });
  it("dificultad según el multiplicador; la alta demanda sube un nivel", async () => {
    const { difficultyOf } = await import("../src/resale");
    expect([difficultyOf(1.2, false), difficultyOf(1.5, false), difficultyOf(2.0, false), difficultyOf(2.6, false), difficultyOf(2.0, true)]).toEqual(["baja", "media", "alta", "muy alta", "muy alta"]);
    expect(estimateResale({ tier: 3, hot: false, dates: 5, countries: 2, observed: [1.8, 2.0], listings: 60 }).difficulty).toBe("alta");
  });
  it("mercado sin precio oficial: lo explica", () =>
    expect(estimateResale({ tier: 3, hot: false, dates: 4, countries: 2, observed: [], listings: 20, marketsWithoutFace: 1 }).basis).toContain("falta el precio oficial"));
  it("sin mercado: modelo con confianza baja y explicación", () => {
    const r = estimateResale({ tier: 3, hot: true, dates: 2, countries: 1, observed: [], listings: 0 });
    expect(r.confidence).toBe("baja");
    expect(r.basis).toContain("alta demanda");
    expect(r.high).toBeGreaterThan(3);
  });
});

describe("modelo de reventa más diferenciado (07-12)", () => {
  const base = { tier: 2, hot: false, dates: 4, countries: 1, observed: [], listings: 0 };
  it("Latinoamérica baja la reventa salvo megaestrellas", () => {
    const eu = estimateResale({ ...base, countryCodes: ["ES"] });
    const mx = estimateResale({ ...base, countryCodes: ["MX", "CO"] });
    expect(mx.high).toBeLessThan(eu.high);
    expect(estimateResale({ ...base, tier: 3, hot: true, countryCodes: ["MX"] }).high).toBeGreaterThan(3);
  });
  it("un recinto pequeño para el artista sube el techo", () => {
    const big = estimateResale({ ...base, capacities: [40000, 45000, 50000] });
    const small = estimateResale({ ...base, capacities: [10000, 45000, 50000] });
    expect(small.high).toBeGreaterThan(big.high);
  });
});
