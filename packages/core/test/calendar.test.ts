import { describe, expect, it } from "vitest";
import { remindersDue, renderDigest, renderReminder, renderWeek, slotKey, toIcs, type SaleSlot } from "../src/calendar";

const slot: SaleSlot = {
  artistId: "a1", artist: "U2", channelId: "CH", label: "Artist Presale", startsAt: "2026-11-10T09:00:00Z",
  dates: [{ city: "Barcelona", country: "ES", localDate: "2027-05-13", url: "https://tm.example/2" }, { city: "Sevilla", country: "ES", localDate: "2027-05-27", url: "https://tm.example/1" }],
};

describe("recordatorios", () => {
  it("24 h antes → nada (lo cubren los resúmenes); 1 h antes → el de 1 h", () => {
    expect(remindersDue([slot], new Set(), new Date("2026-11-09T09:30:00Z"))).toEqual([]);
    expect(remindersDue([slot], new Set(), new Date("2026-11-10T08:05:00Z")).map((d) => d.reminder.key)).toEqual(["1h"]);
  });
  it("a 8 minutos y sin enviar nada antes → solo el de 10 min (los demás se dan por enviados)", () => {
    const [d] = remindersDue([slot], new Set(), new Date("2026-11-10T08:52:00Z"));
    expect(d!.reminder.key).toBe("10m");
    expect(d!.skip).toEqual([`${slotKey(slot)}|1h`]);
  });
  it("ya enviado o ya empezada → nada", () => {
    expect(remindersDue([slot], new Set([`${slotKey(slot)}|1h`]), new Date("2026-11-10T08:30:00Z"))).toEqual([]);
    expect(remindersDue([slot], new Set(), new Date("2026-11-10T09:01:00Z"))).toEqual([]);
  });
  it("un mensaje para todas las ventas de la misma hora, una línea por artista", () => {
    const raye = { ...slot, artistId: "a2", artist: "RAYE", channelId: "R", label: "MCD Presale", dates: [{ city: "Dublin", country: "IE", localDate: "2027-06-24", url: "u" }] };
    expect(renderReminder([{ slot, labels: ["Artist Presale"] }, { slot: raye, labels: ["MCD Presale", "Live Nation Presale"] }], "en 1 hora")).toBe(
      `⏰ **En 1 hora** · <t:${Date.parse(slot.startsAt) / 1000}:F>\n• **U2** · Artist Presale · 🇪🇸 Barcelona, 🇪🇸 Sevilla → <#CH>\n• **RAYE** · MCD Presale · Live Nation Presale · 🇮🇪 Dublin → <#R>`,
    );
  });
});

describe("resúmenes y calendario", () => {
  const now = new Date("2026-11-09T20:00:00Z");
  it("daily: solo mañana, una línea por artista con sus horas y su canal", () => {
    const later = { ...slot, label: "General Sale", startsAt: "2026-11-10T10:30:00Z" };
    const other = { ...slot, artistId: "a2", artist: "Meshuggah", channelId: "M", startsAt: "2026-11-10T08:00:00Z" };
    const dayAfter = { ...slot, artistId: "a3", artist: "Muse", channelId: "X", startsAt: "2026-11-11T09:00:00Z" };
    const d = renderDigest([slot, later, other, dayAfter], now).join("\n");
    expect(d).toContain("# 🌙 Daily Release · Tuesday 10 November");
    expect(d).toContain("`09:00` <#M>\n`10:00/11:30` <#CH>");
    expect(d).not.toContain("<#X>"); // pasado mañana no sale
    expect(d).not.toContain("Artist Presale");
  });
  it("daily sin ventas mañana → día de descanso", () => {
    expect(renderDigest([{ ...slot, startsAt: "2026-11-12T09:00:00Z" }], now).join("\n")).toContain("Rest day");
  });
  it("weekly: los 7 días siguientes por día, en formato compacto", () => {
    const w = renderWeek([slot, { ...slot, artistId: "a3", channelId: "X", startsAt: "2026-11-16T09:00:00Z" }, { ...slot, artistId: "a4", channelId: "Y", startsAt: "2026-11-17T09:00:00Z" }], now).join("\n");
    expect(w).toContain("# 🗓️ Weekly · Tuesday 10 November – Monday 16 November");
    expect(w).toContain("## Tuesday 10 November\n`10:00` <#CH>");
    expect(w).toContain("<#X>");
    expect(w).not.toContain("<#Y>");
  });
  it(".ics válido con aviso 10 min antes", () => {
    const ics = toIcs([slot], now);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART:20261110T090000Z");
    expect(ics).toContain("TRIGGER:-PT10M");
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });
});

describe("esta semana: un día largo se ve igual que uno corto", () => {
  it("sin líneas en blanco entre las ventas de un mismo día", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      artistId: `a${i}`, artist: `Artista número ${i} con nombre largo`, channelId: `C${i}`, label: "Live Nation Presale",
      startsAt: "2026-11-11T09:00:00Z", dates: [{ city: "Ciudad", country: "US", localDate: "2027-07-01", url: "u" }],
    }));
    const msgs = renderWeek(many, new Date("2026-11-09T12:00:00Z"));
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(m).not.toMatch(/>\n\n`/);
    expect(msgs.every((m) => m.length <= 1900)).toBe(true);
  });
});

describe("una línea por artista y día", () => {
  it("junta las ventas de la misma hora y añade las de otra hora en la misma línea", async () => {
    const { artistLines } = await import("../src/calendar");
    const mk = (label: string, at: string, city: string, cc = "DE") => ({ artistId: "nk", artist: "Noah Kahan", channelId: "NK", label, startsAt: at, dates: [{ city, country: cc, localDate: "2027-07-02", url: `u-${city}` }] });
    const lines = artistLines([
      mk("Artist Presale", "2026-11-10T11:00:00Z", "Berlin"),
      mk("Telekom Prio Tickets", "2026-11-10T11:00:00Z", "Berlin"),
      mk("Venta general", "2026-11-10T17:00:00Z", "Tampa", "US"),
      { artistId: "u2", artist: "U2", channelId: "U2", label: "Venta general", startsAt: "2026-11-10T09:00:00Z", dates: [{ city: "Milano", country: "IT", localDate: "2027-07-09", url: "m" }] },
    ]);
    expect(lines).toEqual([
      "`10:00` **U2** · Venta general · 🇮🇹 Milano → <#U2>",
      "`12:00` **Noah Kahan** · Artist Presale · Telekom Prio Tickets · 🇩🇪 Berlin — `18:00` Venta general · 🇺🇸 Tampa → <#NK>",
    ]);
  });
});

describe("países con varias horas el mismo día (USA, Canadá)", () => {
  it("un solo tramo con el rango de horas, sin repetir ciudades ni etiquetas", async () => {
    const { artistLines } = await import("../src/calendar");
    const mk = (label: string, at: string, places: [string, string][]) => ({ artistId: "bb", artist: "Beach Bunny", channelId: "BB", label, startsAt: at, dates: places.map(([city, country]) => ({ city, country, localDate: "2027-04-01", url: city })) });
    const lines = artistLines([
      mk("Venta general", "2026-11-13T09:00:00Z", [["Zürich", "CH"]]),
      mk("Citi® Cardmember Preferred Tickets", "2026-11-13T15:00:00Z", [["Atlanta", "US"], ["Detroit", "US"]]),
      mk("Venta general", "2026-11-13T15:00:00Z", [["Atlanta", "US"], ["Detroit", "US"]]),
      mk("T-Mobile® Concert Perks", "2026-11-13T16:00:00Z", [["Chicago", "US"]]),
      mk("Citi ® Cardmember Preferred Tickets", "2026-11-13T16:00:00Z", [["Chicago", "US"]]),
      mk("Venta general", "2026-11-13T17:00:00Z", [["Denver", "US"], ["Vancouver", "CA"]]),
      mk("Venta general", "2026-11-13T18:00:00Z", [["Los Angeles", "US"]]),
    ]);
    expect(lines).toEqual([
      "`10:00` **Beach Bunny** · Venta general · 🇨🇭 Zürich — `16:00` Citi® Cardmember Preferred Tickets · Venta general · T-Mobile® Concert Perks · 🇺🇸 USA 16:00–19:00, 🇨🇦 CANADA 18:00 → <#BB>",
    ]);
  });
});


describe("cierre de semana (anuncios generales)", () => {
  it("con @everyone, lo que viene y la firma de Koyrax", async () => {
    const { renderWeeklyThanks } = await import("../src/calendar");
    const t = renderWeeklyThanks({ salesNext7: 12, artists: 5, drops: 3, topArtists: ["U2", "Bon Jovi"] }, new Date("2026-12-13T19:00:00Z"));
    expect(t.startsWith("@everyone\n")).toBe(true);
    expect(t).toContain("**12** ticket sales coming in the next 7 days across **5** artists");
    expect(t).toContain("**U2**, **Bon Jovi**");
    expect(t).toContain("Koyrax Team");
  });
});
