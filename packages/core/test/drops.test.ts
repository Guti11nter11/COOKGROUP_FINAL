import { describe, it, expect } from "vitest";
import { dropDate, dropName, dropPrice, dropSku, isProfitable, isUpcoming, mergeDrops, parseDropFeed, renderDropCard, sneakerFromEntry, stockxResale, dropRisk, type Drop } from "../src/drops";

const NOW = new Date("2026-12-01T12:00:00Z");
const PUB = new Date("2026-11-30T15:00:00Z");
const FEED = `<?xml version="1.0"?><rss><channel>
<item><title>Travis Scott x Air Jordan 1 Low OG &#8220;Velvet Brown&#8221; Releases December 12th</title>
<link>https://sneakernews.example/ts-aj1</link><pubDate>Sun, 30 Nov 2026 15:00:00 +0000</pubDate>
<category><![CDATA[Travis Scott]]></category><category><![CDATA[Air Jordan 1 Low]]></category>
<description><![CDATA[<p>Cactus Jack is back.</p>]]></description>
<content:encoded><![CDATA[<img src="https://img.example/ts.jpg"><p>Release Date: December 12th, 2026<br>Price: $150<br>Style Code: DM7866-202</p>]]></content:encoded></item>
<item><title>Nike LeBron 24 &#8220;Christmas&#8221; Releases December 2026</title>
<link>https://sneakerfiles.example/lebron</link><pubDate>Sun, 30 Nov 2026 10:00:00 +0000</pubDate>
<content:encoded><![CDATA[<p>Release Date: December 18, 2026 Style Code: IO8205-300 Price: $200 Where to Buy: SNKRS</p>]]></content:encoded></item>
<item><title>Frank Cooker Reveals The Nike Air Bakin In Black And Yellow</title><link>https://x.example/a</link><pubDate>Sun, 30 Nov 2026 10:00:00 +0000</pubDate></item>
</channel></rss>`;

describe("RSS de lanzamientos de sneakers", () => {
  const entries = parseDropFeed(FEED);
  it("lee título, enlace, texto, categorías e imagen", () => {
    expect(entries).toHaveLength(3);
    expect(entries[0]!.title).toBe("Travis Scott x Air Jordan 1 Low OG “Velvet Brown” Releases December 12th");
    expect(entries[0]!.categories).toContain("Travis Scott");
    expect(entries[0]!.image).toBe("https://img.example/ts.jpg");
    expect(entries[0]!.text).toContain("Style Code: DM7866-202");
  });
  it("drop con fecha, SKU, precio y colaboración; sin fecha → no es un lanzamiento", () => {
    const ts = sneakerFromEntry(entries[0]!, NOW)!;
    expect(ts).toMatchObject({ id: "sneakers:DM7866-202", name: 'Travis Scott x Air Jordan 1 Low OG "Velvet Brown"', date: "2026-12-12", sku: "DM7866-202", retail: { amount: 150, currency: "USD" }, collab: "Travis Scott" });
    expect(isProfitable(ts)).toBe(true);
    expect(dropRisk(ts)).toBe(1.5);
    const lebron = sneakerFromEntry(entries[1]!, NOW)!;
    expect(lebron).toMatchObject({ date: "2026-12-18", sku: "IO8205-300", collab: null });
    expect(isProfitable(lebron)).toBe(false); // sin colaboración ni reventa ≥ 1,3×
    expect(sneakerFromEntry(entries[2]!, NOW)).toBeNull();
  });
  it("con reventa ≥ 1,3× también es rentable aunque no sea colaboración", () => {
    const d = { ...sneakerFromEntry(entries[1]!, NOW)!, resale: { low: 280, high: 320, source: "StockX" } };
    expect(isProfitable(d)).toBe(true);
    expect(dropRisk(d)).toBe(3);
  });
});

describe("extracción", () => {
  it("fechas: exacta, sin año (siguiente), solo mes", () => {
    expect(dropDate("X Releases January 9th", "", PUB)).toEqual({ date: "2027-01-09", when: null });
    expect(dropDate("X", "Release Date: Dec. 5, 2026", PUB)).toEqual({ date: "2026-12-05", when: null });
    expect(dropDate("atmos x ASICS GEL-Tokyo Dropping December 2026", "", PUB)).toEqual({ date: null, when: "December 2026" });
    expect(dropDate("Nike Air Bakin In Black", "", PUB)).toEqual({ date: null, when: null });
  });
  it("precio, SKU y nombre", () => {
    expect(dropPrice("Retail: €129.99")).toEqual({ amount: 129.99, currency: "EUR" });
    expect(dropPrice("sin precio")).toBeNull();
    expect(dropSku("Style Code: JR1234 Price")).toBe("JR1234");
    expect(dropSku("color: Black IO8205-300")).toBe("IO8205-300");
    expect(dropSku("Release 2026")).toBeNull();
    expect(dropName("Off-White x Nike Dunk Low Dropping This Week")).toBe("Off-White x Nike Dunk Low");
    expect(dropName("Fragment x Air Jordan 3: Official Images")).toBe("Fragment x Air Jordan 3");
  });
  it("por llegar: día o mes en curso; lo pasado, no", () => {
    expect(isUpcoming({ date: "2026-12-01" }, NOW)).toBe(true);
    expect(isUpcoming({ date: "2026-11-30" }, NOW)).toBe(false);
    expect(isUpcoming({ date: null, when: "December 2026" }, NOW)).toBe(true);
    expect(isUpcoming({ date: null, when: "November 2026" }, NOW)).toBe(false);
  });
  it("une el mismo drop de dos blogs (por SKU o nombre) con los datos más completos", () => {
    const a: Drop = { id: "sneakers:x", vertical: "sneakers", name: "Fragment x AJ3", date: null, when: "December 2026", sku: null, links: [], source: "a" };
    const b: Drop = { ...a, id: "sneakers:y", date: "2026-12-20", when: null, retail: { amount: 230, currency: "USD" }, source: "b" };
    expect(mergeDrops([a, b])).toEqual([{ ...a, date: "2026-12-20", when: null, retail: { amount: 230, currency: "USD" }, resale: undefined, collab: undefined, image: undefined, sku: null }]);
  });
});

describe("tarjeta de Koyrax", () => {
  it("sneakers: fecha, SKU, Risk, Price, Resell, Best Sizes y StockX/GOAT", () => {
    const d = sneakerFromEntry(parseDropFeed(FEED)[0]!, NOW)!;
    const c = renderDropCard({ ...d, resale: { low: 300, high: 450, source: "StockX" }, bestSizes: ["US 4-7", "US 12+"] });
    expect(c.color).toBe(0x0d85c9);
    expect(c.footer.text).toBe("Koyrax Community");
    expect(c.title).toContain('Travis Scott x Air Jordan 1 Low OG "Velvet Brown"');
    expect(c.thumbnail).toEqual({ url: "https://img.example/ts.jpg" });
    const t = c.description;
    expect(t).toContain(`**Release Date: <t:${Date.parse("2026-12-12T15:00:00Z") / 1000}:D>**`);
    expect(t).toContain("**SKU:** DM7866-202");
    expect(t).toContain("**Risk:** 🟢 1 / 5");
    expect(t).toContain("**Price:** $150");
    expect(t).toContain("**Resell Price:** $300 - $450 (x2 - 3)");
    expect(t).toContain("**Best Sizes:** US 4-7, US 12+");
    expect(t).toContain("[StockX](https://stockx.com/search?s=DM7866-202)");
    expect(t).toContain("[GOAT](https://www.goat.com/search?query=DM7866-202)");
  });
  it("collectibles: Date, Risk, Retail, Resell, Buy Limit, multiplicador y Drop Links", () => {
    const d: Drop = {
      id: "collectibles:etb", vertical: "collectibles", name: "Pokémon TCG Prismatic Evolutions Elite Trainer Box", date: "2027-01-17",
      retail: { amount: 49.99, currency: "USD" }, resale: { low: 90, high: 120, source: "eBay" }, buyLimit: "2 per order",
      links: [{ label: "Pokémon Center", url: "https://www.pokemoncenter.com/" }], source: "https://pokebeach.example/x",
    };
    const t = renderDropCard(d).description;
    expect(t).toContain("**Date: <t:");
    expect(t).toContain("**Retail:** $49.99");
    expect(t).toContain("**Resell:** $90 - $120");
    expect(t).toContain("**Buy Limit:** 2 per order");
    expect(t).toContain("**Multiplier:** x1.8 - 2.4");
    expect(t).toContain("Drop Times & Links");
    expect(t).toContain("[Pokémon Center](https://www.pokemoncenter.com/)");
    expect(t).toContain("Cardmarket");
    expect(isProfitable(d)).toBe(true);
  });
});

describe("collectibles desde RSS", () => {
  it("solo productos con reventa (ETB, Labubu, RLC…) y con fecha; límite de compra si lo dice", async () => {
    const { collectibleFromEntry } = await import("../src/drops");
    const e = (title: string, text = "") => ({ title, link: "https://x.example/a", pubDate: "Sun, 30 Nov 2026 10:00:00 +0000", text, categories: [], image: null });
    const etb = collectibleFromEntry(e("Pokémon TCG: Ascended Heroes Elite Trainer Box Releases January 30", "Retail: $59.99. Limit 2 per customer."), NOW)!;
    expect(etb).toMatchObject({ vertical: "collectibles", name: "Pokémon TCG Ascended Heroes Elite Trainer Box", date: "2027-01-30", retail: { amount: 59.99, currency: "USD" }, buyLimit: "2 per order" });
    expect(isProfitable(etb)).toBe(true);
    expect(collectibleFromEntry(e("New Pokémon anime episode airs December 5"), NOW)).toBeNull();
    expect(collectibleFromEntry(e("Labubu restock coming soon"), NOW)).toBeNull(); // sin fecha
  });
});

describe("resúmenes semanales", () => {
  it("«…, SoleFly x Air Jordan 5, And More Releasing December 5» no es un drop", () => {
    const e = { title: "Air Jordan 11, SoleFly x Air Jordan 5, And More Releasing December 5", link: "x", pubDate: "", text: "", categories: [], image: null };
    expect(sneakerFromEntry(e, NOW)).toBeNull();
  });
});

describe("no son drops", () => {
  const e = (title: string) => ({ title, link: "x", pubDate: "", text: "", categories: [], image: null });
  it("exposiciones o títulos sin nombre de producto", () => {
    expect(sneakerFromEntry(e("The BAPE STA 25th Anniversary Exhibition Opens December 5"), NOW)).toBeNull();
    expect(sneakerFromEntry(e("Releasing December 6th"), NOW)).toBeNull();
  });
});

describe("sneakers: solo zapatillas y riesgo por colaboración (07-12)", () => {
  const e = (title: string, cats: string[] = []) => ({ title, link: "x", pubDate: "Sun, 30 Nov 2026 10:00:00 +0000", text: "", categories: cats, image: null });
  it("«Baby Milo Gets A Dr. Doom» (figura de BAPE) no es una zapatilla", () => {
    expect(sneakerFromEntry(e("BAPE Baby Milo Gets A Dr. Doom Releasing December 12"), NOW)).toBeNull();
  });
  it("BAPE es 4.5 (no rentable); Off-White 2 (rentable)", () => {
    const bape = sneakerFromEntry(e("BAPE STA Low Releasing December 12"), NOW)!;
    expect(dropRisk(bape)).toBe(4.5);
    expect(isProfitable(bape)).toBe(false);
    const ow = sneakerFromEntry(e("Off-White x Nike Air Force 1 Releasing December 20"), NOW)!;
    expect(dropRisk(ow)).toBe(2);
    expect(isProfitable(ow)).toBe(true);
  });
});

describe("modelos muy demandados y tiendas (08-12)", () => {
  const e = (title: string, text = "") => ({ title, link: "x", pubDate: "Sun, 30 Nov 2026 10:00:00 +0000", text, categories: [], image: null });
  it("AJ11 y Kobe Protro sin colaboración se publican; un modelo normal no", () => {
    const aj11 = sneakerFromEntry(e('Air Jordan 11 "Gamma Blue" Releasing December 13'), NOW)!;
    expect(aj11.hype).toBe("Air Jordan 11 Retro");
    expect(isProfitable(aj11)).toBe(true);
    const kobe = sneakerFromEntry(e('Nike Kobe 6 Protro "Reverse Grinch" Releasing December 20'), NOW)!;
    expect(dropRisk(kobe)).toBe(2);
    expect(isProfitable(sneakerFromEntry(e("Nike Air Max 90 Releasing December 20"), NOW)!)).toBe(false);
  });
  it("tiendas: las de «Where to Buy» o, si no, las de la marca; SNKRS con su hora", () => {
    const d = sneakerFromEntry(e("Air Jordan 4 Retro Releasing December 20", "Style Code: FV5029-006 Price: $215 Where to Buy: Nike, Foot Locker More Info: x"), NOW)!;
    expect(d.links.map((l) => l.label)).toEqual(["Nike SNKRS", "Foot Locker"]);
    expect(d.links[0]!.time).toBe("10:00 CET (EU) · 10:00 ET (US)");
    const t = renderDropCard(d).description;
    expect(t).toContain("[Nike SNKRS](https://www.nike.com/launch) · 10:00 CET (EU) · 10:00 ET (US)");
    expect(t).toContain("**Hype model:** Air Jordan 4 Retro");
    expect(sneakerFromEntry(e("adidas Samba OG Releasing December 20"), NOW)!.links.map((l) => l.label)).toEqual(["adidas CONFIRMED", "END. Launches (raffle)"]);
  });
});

describe("collectibles verificados (data/collectibles.json)", () => {
  it("Flowing Fists: rentables, con fecha, tiendas y notas en la tarjeta", async () => {
    const { default: data } = await import("../../../data/collectibles.json");
    const items = data.items as Drop[];
    expect(items.length).toBeGreaterThanOrEqual(3);
    for (const d of items) {
      expect(isProfitable(d)).toBe(true);
      expect(isUpcoming(d, NOW)).toBe(true);
    }
    const t = renderDropCard(items[0]!).description;
    expect(t).toContain("**Retail:** $89.99");
    expect(t).toContain("[GameStop (pre-order)](https://www.gamestop.com/");
    expect(t).toContain("ℹ️ Pokémon Center: account needed");
  });
});

describe("reventa de StockX", () => {
  const drop = { sku: "HQ8487-100", retail: { amount: 200, currency: "USD" } };
  const item = {
    styleId: "HQ8487 100",
    currency: "USD",
    productUrl: "https://stockx.com/x",
    variantSizes: [
      { size: "8", lastSale: 300 },
      { size: "9", lastSale: 420 },
      { size: "10", lowestAsk: 380 },
      { size: "11", lastSale: 250 },
      { size: "13", lastSale: 0, lowestAsk: null },
    ],
  };
  it("tramo central y las tallas que más pagan, solo con el mismo SKU", () => {
    const r = stockxResale(drop, [{ styleId: "OTHER-1", lastSale: 999 }, item])!;
    expect(r.resale).toEqual({ low: 250, high: 380, source: "StockX" });
    expect(r.bestSizes).toEqual(["9", "10", "8"]);
    expect(r.url).toBe("https://stockx.com/x");
  });
  it("sin SKU, sin coincidencia o con otra moneda no hay reventa", () => {
    expect(stockxResale({ sku: null, retail: drop.retail }, [item])).toBeNull();
    expect(stockxResale({ sku: "DZ0000-001", retail: drop.retail }, [item])).toBeNull();
    expect(stockxResale({ sku: drop.sku, retail: { amount: 200, currency: "EUR" } }, [item])).toBeNull();
  });
  it("sin tallas usa el precio del producto", () => {
    expect(stockxResale(drop, [{ styleId: "HQ8487-100", lowestAsk: 310 }])!.resale).toEqual({ low: 310, high: null, source: "StockX" });
  });
});
