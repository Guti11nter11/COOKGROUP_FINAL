import { describe, it, expect } from "vitest";
import fixture from "./fixtures/tm-events.json";
import { normalizeTmEvent } from "../src/ticketmaster";
import { detectAlerts } from "../src/changes";
import { LAYOUT, CHANNEL_NAME, planGuildLayout, renamedCategory, channelFor, renderAlertMessage } from "../src/discord";

const CAT = 4;

describe("planGuildLayout (Koyrax)", () => {
  it("servidor vacío → crea todas las categorías y canales del layout, en inglés", () => {
    const ops = planGuildLayout([], true);
    const cats = ops.filter((o) => o.op === "create_category").map((o) => o.name);
    expect(cats).toEqual(LAYOUT.map((c) => c.name));
    expect(cats).toContain("📁 ARCHIVED TICKETS");
    const chans = ops.filter((o) => o.op === "create_channel");
    expect(chans).toHaveLength(LAYOUT.flatMap((c) => c.channels).length);
    expect(chans.map((c) => c.name)).toEqual(expect.arrayContaining(["extra-dates", "🔐-sign-ups", "archive"]));
    expect(chans.find((c) => c.name === "🔐-sign-ups")).toMatchObject({ private: true });
  });

  it("renombra lo de GIRA en su sitio (categorías, también «🎤 GIRAS 2», y canales con su clave)", () => {
    const existing = [
      { id: "1", name: "📌 INICIO", type: CAT, parent_id: null },
      { id: "2", name: "bienvenida", type: 0, parent_id: "1" },
      { id: "3", name: "🎤 GIRAS 2", type: CAT, parent_id: null },
      { id: "4", name: "🚨 ALERTAS", type: CAT, parent_id: null },
      { id: "5", name: "registros-abiertos", type: 0, parent_id: "4" },
    ];
    const ops = planGuildLayout(existing, true);
    expect(ops).toContainEqual({ op: "delete", id: "1", name: "📌 INICIO" }); // categoría retirada y vacía
    expect(ops).toContainEqual({ op: "rename", id: "3", name: "🎟️ TICKETS EU 2" });
    expect(ops).toContainEqual({ op: "delete", id: "2", name: "bienvenida" });
    expect(ops).toContainEqual({ op: "delete", id: "5", name: "registros-abiertos" });
    expect(ops.some((o) => o.op === "create_channel" && o.name === "welcome")).toBe(false);
    expect(renamedCategory("🎤 GIRAS 3")).toBe("🎟️ TICKETS EU 3");
    expect(renamedCategory("🎤 GIRASOL")).toBeNull();
    expect(CHANNEL_NAME["fechas-extra"]).toBe("extra-dates");
  });

  it("idempotente: con todo ya en Koyrax no hay cambios; nunca toca canales ajenos ni borra", () => {
    const existing = LAYOUT.flatMap((c, i) => [
      { id: `c${i}`, name: c.name, type: CAT, parent_id: null },
      ...c.channels.map((ch, j) => ({ id: `c${i}-${j}`, name: ch.name, type: 0, parent_id: `c${i}` })),
    ]);
    expect(planGuildLayout([...existing, { id: "9", name: "charla", type: 0, parent_id: null }], true)).toEqual([]);
  });

  it("con Comunidad: daily-release es de anuncios; sin ella, de texto", () => {
    expect(planGuildLayout([], true).find((o) => o.name === "daily-release")).toMatchObject({ type: 5 });
    expect(planGuildLayout([], false).find((o) => o.name === "daily-release")).toMatchObject({ type: 0 });
  });
});

describe("channelFor", () => {
  it.each([
    ["new_event", "nuevas-giras"],
    ["status_changed", "nuevas-giras"],
    ["extra_date", "fechas-extra"],
    ["sale_added", "preventas"],
    ["sale_changed", "preventas"],
    ["sale_soon", "preventas"],
  ] as const)("%s → #%s", (k, c) => expect(channelFor(k)).toBe(c));
});

describe("renderAlertMessage", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const show = normalizeTmEvent((fixture._embedded.events as any[])[0])!;
  const alert = detectAlerts(null, show, { bootstrap: false, knownDatesInCountry: 0, artistName: "U2", tier: 3 })[0]!;
  const day = new Date("2026-11-08T12:00:00Z");

  it("muestra horas de Madrid y Londres, marca de tiempo de Discord y enlace oficial", () => {
    const text = JSON.stringify(renderAlertMessage(alert, show, day));
    expect(text).toContain("Madrid 09:00 · Londres 08:00");
    expect(text).toContain(`<t:${Date.parse("2026-11-10T08:00:00Z") / 1000}:F>`);
    expect(text).toContain(show.url);
    expect(text).toContain("U2");
  });

  it("lista las preventas en orden", () => {
    const text = JSON.stringify(renderAlertMessage(alert, show, day));
    expect(text.indexOf("Artist Presale")).toBeLessThan(text.indexOf("Priority from O2"));
    expect(text.indexOf("Priority from O2")).toBeLessThan(text.indexOf("Venta general"));
  });

  it("de noche y no urgente → mensaje silencioso (flags 4096); de día → normal", () => {
    expect(renderAlertMessage(alert, show, new Date("2026-11-08T02:12:00Z")).flags).toBe(4096);
    expect(renderAlertMessage(alert, show, day).flags).toBeUndefined();
  });
});

describe("renderAlertMessage: hora del concierto", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = structuredClone((fixture._embedded.events as any[])[0]);
  raw._embedded.venues[0] = { ...raw._embedded.venues[0], id: "WEM", name: "Wembley Stadium", timezone: "Europe/London", city: { name: "London" }, country: { countryCode: "GB" } };
  raw.dates.start = { localDate: "2027-06-12", dateTime: "2027-06-12T18:30:00Z" };
  const s = normalizeTmEvent(raw)!;
  const a = detectAlerts(null, s, { bootstrap: false, knownDatesInCountry: 0, artistName: "U2", tier: 3 })[0]!;
  it("recinto fuera de Madrid → hora local etiquetada y equivalencia en Madrid", () => {
    const text = JSON.stringify(renderAlertMessage(a, s, new Date("2026-11-08T12:00:00Z")));
    expect(text).toContain("19:30 (hora local)");
    expect(text).toContain("20:30 en Madrid");
  });
});

describe("channelFor con deporte", () => {
  it.each([
    ["new_event", "nfl", "nfl"],
    ["sale_added", "football", "futbol"],
    ["extra_date", "f1", "f1"],
    ["new_event", "tennis", "tenis"],
    ["new_event", "other_sport", "otros-deportes"],
    ["new_event", "music", "nuevas-giras"],
    ["sale_added", "other", "preventas"],
  ] as const)("%s + %s → #%s", (k, t, c) => expect(channelFor(k, t)).toBe(c));
  it("TICKETS SPORTS: fútbol, tenis y otros (sin NFL ni F1)", () =>
    expect(LAYOUT.find((c) => c.name === "⚽ TICKETS FOOTBALL")!.channels.map((c) => c.name)).toEqual(["football", "tennis", "other-sports"]));
});

describe("servidor de la comunidad: nunca destructivo", () => {
  it("con un #general, #welcome o «📌 INICIO» suyos: no borra ni renombra nada, solo crea", () => {
    const theirs = [
      { id: "g", name: "general", type: 0, parent_id: null },
      { id: "w", name: "welcome", type: 0, parent_id: null },
      { id: "c", name: "📌 INICIO", type: CAT, parent_id: null },
      { id: "n", name: "news", type: 0, parent_id: "c" },
    ];
    const ops = planGuildLayout(theirs, true, false);
    expect(ops.every((o) => o.op === "create_category" || o.op === "create_channel")).toBe(true);
    expect(ops.length).toBeGreaterThan(0);
  });
});
