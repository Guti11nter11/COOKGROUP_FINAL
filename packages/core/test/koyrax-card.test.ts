import { describe, it, expect } from "vitest";
import type { Show } from "../src/ticketmaster";
import { renderTicketCard, ticketDrop } from "../src/sheet";
import { KOYRAX, koyraxChannelName, multiplier, riskFromMultiplier } from "../src/brand";

const NOW = new Date("2026-11-08T12:00:00Z");
const show = (id: string, cc: string, city: string, date: string, sales: [string, string, string][]): Show => ({
  source: "ticketmaster", sourceId: id, name: "U2 - World Tour 2027", attractionIds: ["K"],
  venue: { tmId: `V${id}`, name: `Stadium ${city}`, city, country: cc, tz: "Europe/Madrid" },
  startsAt: `${date}T19:00:00Z`, localDate: date, status: "onsale", ticketLimit: "Límite de 4 entradas por persona.",
  url: `https://tm.example/${id}`, isPackage: false,
  sales: sales.map(([kind, label, at]) => ({ kind: kind as never, label, startsAt: at, endsAt: null, url: null, orderRank: 0 })),
});
const shows = [
  show("1", "ES", "Sevilla", "2027-05-27", [["artist", "Artist Presale", "2026-11-10T09:00:00Z"], ["general", "General", "2026-11-13T09:00:00Z"]]),
  show("2", "GB", "London", "2027-06-18", [["artist", "Artist Presale", "2026-11-10T10:00:00Z"]]),
];
const extras = {
  prices: { "1": { min: 45, max: 250, currency: "EUR", source: "x" }, "2": { min: 60, max: 300, currency: "EUR", source: "x" } },
  venues: { V1: { capacity: 60000 }, V2: { capacity: 90000 } },
  resale: { low: 1.5, high: 3, confidence: "media" as const, basis: "" },
};

describe("Koyrax ticket card", () => {
  const card = renderTicketCard({ name: "U2" }, shows, NOW, extras, "123");
  it("brand: colour, title, footer, Exclusive Koyrax with channel link", () => {
    expect(card.color).toBe(0x0d85c9);
    expect(card.title).toBe(`${KOYRAX.title} U2 ${KOYRAX.title}`);
    expect(card.footer.text).toBe("Koyrax Community");
    expect(card.description).toContain("**Exclusive Koyrax**");
    expect(card.description).toContain("<#123>");
  });
  it("General Sale with Discord time, limit, risk, prices, resell, capacity and links (English)", () => {
    const d = card.description;
    expect(d).toContain(`**General Sale: <t:${Date.parse("2026-11-13T09:00:00Z") / 1000}:f>**`);
    expect(d).toContain("**Ticket Limit:** 4 per person");
    expect(d).toContain("**Risk:** 1 / 5");
    expect(d).toContain("**Prices:** €45 - €300");
    expect(d).toContain("**Resell Prices:** x1.5 - 3");
    expect(d).toContain("**Capacity:** 60,000 - 90,000");
    expect(d).toContain("**RESELL LINKS**");
    expect(d).toContain("viagogo.com");
    expect(d).not.toMatch(/Límite|Reventa|entradas|por persona/);
  });
  it("without general sale: First Presale; without resale: risk 3", () => {
    const c = renderTicketCard({ name: "U2" }, [shows[1]!], NOW);
    expect(c.description).toContain(`**First Presale: <t:${Date.parse("2026-11-10T10:00:00Z") / 1000}:f>**`);
    expect(c.description).toContain("**Risk:** 3 / 5");
    expect(c.description).not.toContain("Resell Prices");
  });
  it("drop and channel name 🟢「DD-MM」Name", () => {
    const d = ticketDrop("U2", shows, NOW, extras);
    expect(d).toEqual({ risk: 1, dropAt: "2026-11-13T09:00:00Z", isGeneral: true });
    expect(koyraxChannelName("Bad Bunny", 2, d.dropAt)).toBe("🟢🟡「13-11」bad-bunny");
    expect(koyraxChannelName("Bad Bunny", 4, null)).toBe("🟡🔴bad-bunny");
  });
  it("risk and multiplier", () => {
    expect(riskFromMultiplier(3, 4)).toBe(1);
    expect(riskFromMultiplier(1, 1.1)).toBe(5);
    expect(multiplier(1.5, 3)).toBe("x1.5 - 3");
    expect(multiplier(2)).toBe("x2");
  });
});
