import { describe, it, expect } from "vitest";
import type { Show } from "../src/ticketmaster";
import { renderArtistSheet, actionableSales, channelSlug, flag, ticketLimitNumber, isSheetActive, sheetShows, money } from "../src/sheet";

const NOW = new Date("2026-11-08T12:00:00Z");
const show = (id: string, cc: string, city: string, date: string, sales: [string, string, string | null][], extra: Partial<Show> = {}): Show => ({
  source: "ticketmaster",
  sourceId: id,
  name: "U2 - The Greatest Show On Earth World Tour 2027",
  attractionIds: ["K8vZ91712W7"],
  venue: { tmId: `V${id}`, name: `Estadio ${city}`, city, country: cc, tz: cc === "GB" ? "Europe/London" : "Europe/Madrid" },
  startsAt: `${date}T19:00:00Z`,
  localDate: date,
  status: "onsale",
  ticketLimit: "Límite de 4 entradas per person.",
  url: `https://tm.example/${id}`,
  isPackage: false,
  sales: sales.map(([kind, label, at]) => ({ kind: kind as never, label, startsAt: at, endsAt: null, url: null, orderRank: 0 })),
  artistUrl: cc === "GB" ? "https://www.ticketmaster.co.uk/u2-tickets/artist/736365" : "https://www.ticketmaster.es/artist/u2-entradas/736365",
  ...extra,
});

const shows = [
  show("1", "ES", "Sevilla", "2027-05-27", [["artist", "Artist Presale", "2026-11-10T09:00:00Z"], ["general", "Venta general", "2026-11-13T09:00:00Z"]]),
  show("2", "ES", "Barcelona", "2027-05-13", [["artist", "Artist Presale", "2026-11-10T09:00:00Z"], ["general", "Venta general", "2026-11-13T09:00:00Z"]]),
  show("3", "GB", "London", "2027-06-18", [["artist", "Artist Presale", "2026-11-10T10:00:00Z"], ["telco", "Priority from O2", "2026-11-11T10:00:00Z"]]),
  show("4", "ES", "Madrid", "2027-05-01", [["general", "Venta general", "2026-10-01T09:00:00Z"]]),
];
const artist = { name: "U2" };


describe("renderArtistSheet (formato tipo Akari)", () => {
  const msgs = renderArtistSheet({ name: "U2", tier: 3 }, shows, NOW);
  const all = msgs.join("\n");
  const T = (iso: string) => `<t:${Date.parse(iso) / 1000}:F>`;

  it("cada mensaje cabe en Discord (≤ 2,000 caracteres)", () => expect(msgs.every((m) => m.length <= 2000)).toBe(true));

  it("cabecera: gira con estrellas, países, límite, reventa para comparar y enlaces; nada de aforo total ni fuentes", () => {
    const head = msgs[0]!;
    expect(head).toMatch(/^# U2 — The Greatest Show On Earth World Tour 2027 ⭐⭐⭐\n/);
    expect(head).toContain("🇪🇸");
    expect(head).toContain("🇬🇧");
    expect(head).toContain("**Ticket Limit:** **4** per person");
    expect(head).not.toContain("Official prices");
    expect(head).not.toContain("Aforo");
    expect(head).not.toContain("Deezer");
    expect(head).toContain("**Resale:** [Viagogo](https://www.viagogo.com/secure/search?q=U2) · [StubHub](https://www.stubhub.com/secure/search?q=U2)");
    expect(head).not.toContain("SeatGeek"); // SeatGeek es venta oficial, no reventa
    expect(head).toContain("[Ticketmaster ES](https://www.ticketmaster.es/artist/u2-entradas/736365)");
    expect(head).toContain("[Ticketmaster UK](https://www.ticketmaster.co.uk/u2-tickets/artist/736365)");
  });

  it("un bloque por preventa (nada repetido): cada hora con sus fechas, solo con la hora de Discord", () => {
    const blocks = all.split(/\n(?=## )/).filter((m) => m.startsWith("## 🎟️ Artist Presale"));
    expect(blocks).toHaveLength(1);
    const b = blocks[0]!;
    expect(b).not.toContain("Madrid ·");
    expect(b).not.toContain("Registro");
    // Preventa del artista: enlace único; mientras no llegue al correo, el enlace general de cada fecha.
    expect(b).not.toContain("Unique link");
    expect(b).toContain(`🕙 ${T("2026-11-10T09:00:00Z")}\n🇪🇸 [Barcelona · Thu 13 May 2027](`);
    // La misma preventa en Reino Unido, a otra hora, dentro del mismo bloque y después.
    expect(b.indexOf(T("2026-11-10T10:00:00Z"))).toBeGreaterThan(b.indexOf("Sevilla"));
    expect(b.indexOf("London")).toBeGreaterThan(b.indexOf(T("2026-11-10T10:00:00Z")));
    expect(b.indexOf("Barcelona")).toBeLessThan(b.indexOf("Sevilla"));
  });

  it("sign up en su propio mensaje, una línea por preventa (sin la venta general)", () => {
    const su = msgs.find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su).toBeDefined();
    expect(su).not.toContain("## 🎟️");
    expect(su).toContain("**Priority from O2** →");
    expect(su).toContain("**Artist Presale** →");
    expect(su).not.toContain("Venta general");
  });

  it("no muestra ventas que ya pasaron", () => expect(all).not.toContain("https://tm.example/4"));

  it("etiquetas que solo cambian en ® o espacios son la misma preventa", () => {
    const s = [
      show("8", "US", "New York", "2027-10-15", [["card", "Citi® Cardmember Preferred Tickets", "2026-11-13T15:00:00Z"]]),
      show("9", "US", "Cuyahoga Falls", "2027-05-14", [["card", "Citi ® Cardmember Preferred Tickets", "2026-11-13T15:00:00Z"]]),
    ];
    const t = renderArtistSheet({ name: "Kings of Leon" }, s, NOW).join("\n");
    expect(t.match(/## 🎟️ Citi/g)).toHaveLength(1);
    expect(t.match(/\*\*Citi/g)).toHaveLength(1); // y una sola línea en Sign up
  });
});

describe("renderArtistSheet: datos de enriquecimiento", () => {
  const msgs = renderArtistSheet(artist, shows, NOW, {
    venues: { V1: { capacity: 70000 }, V2: { capacity: 55926 } },
    prices: {
      "1": { min: 85, max: 255, currency: "EUR", source: "abc.es", zones: [{ name: "PL1 Grada", price: 255 }, { name: "PL5 Grada", price: 85 }] },
      "2": { min: 85, max: 255, currency: "EUR", source: "mercadeopop.com", zones: [{ name: "Pista", price: 181.5 }, { name: "PL1 Grada", price: 255 }, { name: "PL5 Grada", price: 85 }] },
      "3": { min: 70, max: 210, currency: "GBP", source: "Ticketmaster" },
    },
    resale: {
      low: 1.8, high: 3.2, confidence: "media", basis: "Basado en 3 giras anteriores de estadio en Europa", difficulty: "muy alta",
      markets: [{ country: "GB", city: "London", localDate: "2027-06-19", median: 320, p25: 240, p75: 450, currency: "USD", listings: 85, source: "StubHub" }],
      history: [{ text: "En 2023 la pista llegó a €600 en reventa", source: "elpais.com" }],
    },
  });
  const head = msgs[0]!;
  const prices = msgs.find((m) => m.startsWith("## 💶 Official prices"))!;
  it("precios en su propio mensaje, uno por país con la tabla más completa y sin fuentes", () => {
    expect(prices).toContain("🇪🇸 **SPAIN**\n• Pista · **€181.50**\n• PL1 Grada · **€255**\n• PL5 Grada · **€85**");
    expect(prices).toContain("🇬🇧 **UNITED KINGDOM:** **£70** – **£210**");
    expect(prices).not.toMatch(/Fuente|abc\.es|mercadeopop/);
    expect(prices).not.toContain("## 🎟️");
  });
  it("aforo solo por recinto", () => {
    expect(head).not.toContain("Aforo");
    expect(msgs.join("\n")).toContain("· Estadio Sevilla (70,000)");
  });
  it("reventa: solo el multiplicador (sin mercado, historial ni explicación del modelo)", () => {
    expect(head).toContain("**Estimated Resale:** ×1.8–×3.2 face value");
    expect(head).toContain("**Difficulty To Get Tickets:** Very High");
    expect(head).not.toContain("Basado en");
    expect(head).not.toContain("mediana");
    expect(head).not.toContain("🕘");
  });
  it("límite de entradas de prensa por país cuando la ticketera no lo da", () => {
    const s = { ...shows[2]!, ticketLimit: null };
    expect(renderArtistSheet(artist, [s], NOW, { limits: { GB: 6 } })[0]).toContain("**Ticket Limit:** **6** per person");
    expect(renderArtistSheet(artist, [s], NOW)[0]).toContain("**Ticket Limit:** Not Confirmed Yet");
    // Sin dato del país: el de la misma gira en otro país.
    expect(renderArtistSheet(artist, [s], NOW, { limits: { DE: 4 } })[0]).toContain("**Ticket Limit:** **4** per person");
  });
  it("money", () => {
    expect(money(1500, "EUR")).toBe("€1,500");
    expect(money(70, "GBP")).toBe("£70");
  });
});

describe("qué fechas van en la ficha", () => {
  const rw = (id: string, name: string, extra: Partial<Show> = {}) => show(id, "GB", "Newport", "2027-06-17", [["general", "General", "2026-12-01T10:00:00Z"]], { name, ...extra });
  it("fuera hoteles, parkings y pases de festivales ajenos; dentro su propio festival", () => {
    const list = [
      rw("a", "Robbie Williams Live 2027"),
      rw("b", "Isle of Wight Festival 2027 - Weekend"),
      rw("c", "Lytham Festival 2027 5 Day Pass"),
      rw("d", "Hotellrom - Robbie Williams Live 27", { isPackage: true }),
      rw("e", "Robbie Williams - Lytham Festival 2027", { localDate: "2027-06-18", startsAt: "2027-06-18T19:00:00Z" }),
    ];
    expect(sheetShows("Robbie Williams", list).map((s) => s.sourceId)).toEqual(["a", "e"]);
    expect(sheetShows("Creamfields", [rw("f", "Creamfields 2027 - Weekend Camping")]).map((s) => s.sourceId)).toEqual(["f"]);
    // Entradas premium, palcos y paquetes de viaje: nunca; siempre el enlace de las entradas normales.
    expect(
      sheetShows("Rush", [
        rw("p1", "Venue Premium - Rush: Fifty Something Tour"),
        rw("p2", "Rush | Logen-Seat in der Ticketmaster Suite"),
        rw("p3", "U2: The Greatest Show On Earth World Tour | Premium"),
        rw("p4", "Official Premium Ticket & Hotel Experiences"),
        rw("p5", "Rush: Fifty Something Tour"),
      ]).map((s) => s.sourceId),
    ).toEqual(["p5"]);
    // Entradas de día o combinadas de un festival ajeno (Graspop) tampoco son del artista.
    expect(sheetShows("Evanescence", [rw("g", "Graspop Metal Meeting 2027 | Friday Tickets"), rw("h", "Graspop Metal Meeting 2027 | Combi 17 - 20 June Tickets")])).toEqual([]);
  });
  it("fuera paquetes por URL y duplicados de la misma fecha (se queda el del artista)", () => {
    const base = show("p1", "FR", "Paris", "2027-07-09", [["general", "Général", "2026-12-01T10:00:00Z"]], { name: "Jamiroquai", url: "https://www.ticketmaster.fr/fr/manifestation/jamiroquai-billet/idmanif/1" });
    const pkg = { ...base, sourceId: "p2", url: "https://www.ticketmaster.fr/fr/manifestation/package-jamiroquai-billet/idmanif/2" };
    expect(sheetShows("Jamiroquai", [base, pkg]).map((x) => x.sourceId)).toEqual(["p1"]);
    const bst = show("h1", "GB", "London", "2027-07-10", [["general", "General", "2026-12-01T10:00:00Z"]], { name: "American Express presents BST Hyde Park", url: "https://www.ticketmaster.co.uk/american-express-presents-bst-hyde-park-london-10-07-2027/event/1" });
    const raye = { ...bst, sourceId: "h2", name: "Amex presents BST Hyde Park - RAYE", url: "https://www.ticketmaster.co.uk/amex-presents-bst-hyde-park-raye-london-10-07-2027/event/2" };
    expect(sheetShows("RAYE", [bst, raye]).map((x) => x.sourceId)).toEqual(["h2"]);
  });
  it("título sin repetir el nombre cuando la gira no tiene nombre propio", () =>
    expect(renderArtistSheet({ name: "The Game" }, [show("g", "NL", "Utrecht", "2027-03-28", [["general", "Venta general", "2026-11-09T09:00:00Z"]], { name: "The Game" })], NOW)[0]).toMatch(/^# <a:Koyrax11:1400819770852642917> The Game <a:Koyrax11:1400819770852642917>\n/));

  it("una reventa oficial no cuenta como venta por llegar", () => {
    const s = show("r", "ES", "Madrid", "2027-05-01", [["official_resale", "Reventa oficial", "2026-12-01T10:00:00Z"], ["general", "Venta general", "2026-10-01T09:00:00Z"]]);
    expect(isSheetActive([s], NOW)).toBe(false);
    expect(renderArtistSheet(artist, [s], NOW).join("\n")).not.toContain("Reventa oficial");
  });
});

describe("dónde registrarse en cada preventa (mensaje de sign up)", () => {
  const jam = (id: string, city: string, cc: string, date: string) =>
    show(id, cc, city, date, [["artist", "Artist Presale", "2026-11-10T09:00:00Z"], ["card", "Mastercard Presale", "2026-11-11T09:00:00Z"], ["unknown", "MOJO Presale", "2026-11-12T09:00:00Z"]], { name: "Jamiroquai" });
  const list = [jam("j1", "Amsterdam", "NL", "2027-07-05"), jam("j2", "London", "GB", "2027-07-16")];
  const msgs = renderArtistSheet({ name: "Jamiroquai" }, list, NOW, {
    homepage: "https://www.jamiroquai.com/",
    signups: [{ url: "https://www.bandsintown.com/t/1?release_id=abc", label: "Bandsintown", city: "Amsterdam", localDate: "2027-07-05" }],
  });
  const su = msgs.find((m) => m.startsWith("## 📝 Sign up"))!;
  const line = (label: string) => su.split("\n").find((l) => l.startsWith(`**${label}**`))!;
  it("preventa del artista → enlace de registro de su web oficial", () =>
    expect(line("Artist Presale")).toBe("**Artist Presale** → Sign up **[HERE](https://www.bandsintown.com/t/1?release_id=abc)**"));
  it("Mastercard → cómo entrar y web del programa", () => expect(line("Mastercard Presale")).toContain("Pay with a Mastercard"));
  it("MOJO → newsletter de MOJO", () => expect(line("MOJO Presale")).toContain("**[HERE](https://www.mojo4music.com/)**"));
  it("solo el momento de salida, nunca hasta cuándo dura", () => {
    const s2 = show("e", "GB", "London", "2027-07-16", [["artist", "Artist Presale", "2026-11-10T09:00:00Z"]]);
    s2.sales[0]!.endsAt = "2026-11-11T21:00:00Z";
    const all = renderArtistSheet({ name: "U2" }, [s2], NOW).join("\n");
    expect(all).toContain(`🕙 <t:${Date.parse("2026-11-10T09:00:00Z") / 1000}:F>`);
    expect(all).not.toContain("Hasta");
  });
  it("sin enlace localizado → lo dice y apunta a la web oficial", () => {
    const none = renderArtistSheet({ name: "Jamiroquai" }, list, NOW, { homepage: "https://www.jamiroquai.com/" }).join("\n");
    expect(none).toContain("**Artist Presale** → sign-up not found yet — check the [official website](https://www.jamiroquai.com/)");
  });
});

describe("giras largas (USA)", () => {
  const cities = ["Atlanta", "Chicago", "Dallas", "Denver", "Houston", "Miami", "Boston", "Seattle", "Phoenix", "Detroit"];
  const list = cities.map((c, i) =>
    show(`us${i}`, "US", c, `2027-07-${String(i + 1).padStart(2, "0")}`, [["registration", "Verified Fan Presale", "2026-11-12T15:00:00Z"], ["general", "General Onsale", "2026-11-14T15:00:00Z"]], { name: "Gira Grande" }),
  );
  const msgs = renderArtistSheet({ name: "Gira Grande", tier: 3 }, list, NOW);
  it("las fechas con enlace salen una vez y cada venta las cita en corto", () => {
    const dates = msgs.find((m) => m.startsWith("## 📍 Dates (10)"))!;
    expect(dates).toContain("[Atlanta · ");
    const vf = msgs.join("\n").split(/\n(?=## )/).find((b) => b.startsWith("## 🎟️ Verified Fan Presale"))!;
    expect(vf).toContain("🇺🇸 Atlanta 1 Jul · Chicago 2 Jul · Dallas 3 Jul");
    expect(vf).not.toContain("https://");
    expect(msgs.length).toBeLessThanOrEqual(5);
  });
});

describe("cómo se entra en cada venta", () => {
  const sales: [string, string, string][] = [["fanclub", "Fan Club Presale", "2026-11-10T09:00:00Z"], ["card", "Mastercard Presale", "2026-11-11T09:00:00Z"], ["general", "Venta general", "2026-11-13T09:00:00Z"]];
  const all = renderArtistSheet({ name: "U2" }, [show("1", "ES", "Barcelona", "2027-05-13", sales)], NOW).join("\n");
  const block = (label: string) => all.split(/\n(?=## )/).find((b) => b.startsWith(`## 🎟️ ${label}`))!;
  it("fan club / artista / registro → enlace único y, mientras no llegue, el enlace general", () => {
    expect(block("Fan Club Presale")).not.toContain("Unique link");
    expect(block("Fan Club Presale")).toContain("(https://tm.example/1)");
  });
  it("con el acceso de tu correo: tu enlace y tu código (uno de cada), sin el enlace general", () => {
    const access = [{ kind: "fanclub" as const, label: "Fan Club Presale", code: "U2FAN26", url: "https://www.ticketmaster.es/event/x?did=fan", receivedAt: "2026-11-09T09:00:00Z" }];
    const t = renderArtistSheet({ name: "U2" }, [show("1", "ES", "Barcelona", "2027-05-13", sales)], NOW, { access }).join("\n");
    const b = t.split(/\n(?=## )/).find((x) => x.startsWith("## 🎟️ Fan Club Presale"))!;
    expect(b).toContain("🔐 **Your access** (from your inbox): **[HERE](https://www.ticketmaster.es/event/x?did=fan)** · code `U2FAN26`");
    expect(b).not.toContain("🔑");
    expect(b).not.toContain("https://tm.example/1");
    // La de Mastercard no es de ese correo: sigue igual.
    expect(t.split(/\n(?=## )/).find((x) => x.startsWith("## 🎟️ Mastercard Presale"))).not.toContain("🔐");
  });
  it("solo con código (sin enlace): el código y el enlace general", () => {
    const access = [{ kind: "card" as const, label: "Mastercard Presale", code: "MC123", url: null, receivedAt: "2026-11-09T09:00:00Z" }];
    const t = renderArtistSheet({ name: "U2" }, [show("1", "ES", "Barcelona", "2027-05-13", sales)], NOW, { access }).join("\n");
    const b = t.split(/\n(?=## )/).find((x) => x.startsWith("## 🎟️ Mastercard Presale"))!;
    expect(b).toContain("🔐 **Your access** (from your inbox): code `MC123`");
    expect(b).toContain("(https://tm.example/1)");
  });
  it("tarjeta → página del evento con el código o la tarjeta", () => {
    expect(block("Mastercard Presale")).not.toContain("Event page + code");
    expect(block("Mastercard Presale")).toContain("(https://tm.example/1)");
  });
  it("venta general → página del evento", () => expect(block("General Sale")).toContain("(https://tm.example/1)"));
  it("Live Nation, SiriusXM y recinto dicen de dónde sale el código", () => {
    const s = show("3", "US", "South Bend", "2027-10-02", [["promoter", "LIVE NATION PRESALE", "2026-11-11T15:00:00Z"], ["platform", "SiriusXM Presale", "2026-11-11T15:00:00Z"], ["venue", "Venue Presale", "2026-11-11T15:00:00Z"]]);
    const t = renderArtistSheet({ name: "Bon Jovi" }, [s], NOW).join("\n");
    expect(t).toContain("Live Nation account: the presale code is published on its website the day before **[HERE](https://www.livenation.com/)**");
    expect(t).toContain("SiriusXM subscribers: the code is in the SXM app · App: [App Store](https://apps.apple.com/us/app/siriusxm-music-sports-news/id317951436)");
    expect(t).not.toContain("Event page + code");
  });
  it("Reserved by Spotify (por invitación) → enlace único", () => {
    const s = show("2", "US", "Tampa", "2027-06-01", [["platform", "Reserved by Spotify", "2026-11-11T14:00:00Z"]]);
    expect(renderArtistSheet({ name: "U2" }, [s], NOW).join("\n")).not.toContain("Unique link");
  });
});

describe("utilidades", () => {
  it("channelSlug", () => {
    expect(channelSlug("Guns N' Roses")).toBe("guns-n-roses");
    expect(channelSlug("ROSALÍA")).toBe("rosalia");
    expect(channelSlug("Florence + The Machine")).toBe("florence-the-machine");
  });
  it("flag", () => expect(flag("ES")).toBe("🇪🇸"));
  it("ticketLimitNumber: el número más repetido", () =>
    expect(ticketLimitNumber(["A max of 6 tickets per person", "A max of 6 tickets per person", "Límite de 4 entradas", null])).toBe(6));
  it("isSheetActive: hay alguna venta futura", () => {
    expect(isSheetActive(shows, NOW)).toBe(true);
    expect(isSheetActive([shows[3]!], NOW)).toBe(false);
  });
});

describe("ticketeras oficiales", () => {
  it("SeatGeek sale en enlaces oficiales (no en reventa)", () => {
    const head = renderArtistSheet({ name: "U2" }, shows, NOW, { ticketers: [{ name: "SeatGeek", url: "https://seatgeek.com/u2-tickets" }] })[0]!;
    expect(head).toContain("[SeatGeek](https://seatgeek.com/u2-tickets)");
    expect(head.split("**Official Links**")[1]).toContain("SeatGeek");
  });
});

describe("solo salidas de entradas (nunca promociones de algo ya a la venta)", () => {
  const w = (kind: string, label: string, startsAt: string) => ({ kind: kind as never, label, startsAt, endsAt: null, url: null, orderRank: 0 });
  it("evento ya a la venta + 'Holiday Gift Guide' / 'Day of Show' → no hay ficha", () => {
    const hunxho = show("h", "US", "Sacramento", "2026-12-13", []);
    hunxho.sales = [w("general", "Public Onsale", "2026-10-01T17:00:00Z"), w("unknown", "Ticketmaster's Holiday Gift Guide", "2026-11-27T18:00:00Z")];
    const pmj = show("p", "US", "Boise", "2026-11-20", []);
    pmj.sales = [w("unknown", "Day of Show", "2026-11-20T10:00:00Z"), w("unknown", "TM Holiday Promo", "2026-11-27T16:00:00Z")];
    expect(isSheetActive([hunxho], NOW)).toBe(false);
    expect(isSheetActive([pmj], NOW)).toBe(false);
  });
  it("una etiqueta rara sin palabra de venta no cuenta; 'Insider Presale' sí", () => {
    const a = show("r", "US", "Austin", "2027-03-01", []);
    a.sales = [w("unknown", "Special Event", "2026-11-20T15:00:00Z")];
    expect(isSheetActive([a], NOW)).toBe(false);
    a.sales = [w("unknown", "Insider Presale", "2026-11-20T15:00:00Z")];
    expect(isSheetActive([a], NOW)).toBe(true);
  });
  it("una preventa de verdad sí", () => {
    const s = show("v", "US", "Atlanta", "2027-07-01", []);
    s.sales = [w("registration", "Verified Fan Presale", "2026-11-12T15:00:00Z"), w("general", "General Onsale", "2026-11-14T15:00:00Z")];
    expect(isSheetActive([s], NOW)).toBe(true);
  });
});

describe("sign up sin repeticiones", () => {
  it("las preventas sin registro localizado van en una sola línea", () => {
    const s = [show("1", "US", "Toronto", "2027-06-02", [["artist", "Artist Presale", "2026-11-11T15:00:00Z"], ["venue", "Blossom Music Center Presale", "2026-11-11T15:00:00Z"], ["unknown", "Official Presale", "2026-11-12T17:00:00Z"]])];
    const su = renderArtistSheet({ name: "Kings of Leon" }, s, NOW).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su.match(/not found yet/g)).toHaveLength(1);
    expect(su).toContain("**Artist Presale** · **Official Presale** → sign-ups not found yet");
  });
});

describe("revisión 17:47: idiomas y registros de terceros", () => {
  it("la misma preventa en otro idioma es un solo bloque (con la etiqueta en inglés)", () => {
    const s = [
      show("1", "GB", "London", "2027-06-01", [["artist", "Artist Presale", "2026-11-12T10:00:00Z"], ["ticketer", "TM Presale", "2026-11-13T10:00:00Z"]]),
      show("2", "FR", "Paris", "2027-06-03", [["artist", "Prévente Artiste", "2026-11-12T09:00:00Z"], ["ticketer", "Ticketmaster Presale", "2026-11-13T09:00:00Z"]]),
      show("3", "ES", "Madrid", "2027-06-05", [["artist", "Preventa artista", "2026-11-12T09:00:00Z"]]),
      show("4", "MX", "Monterrey", "2027-06-07", [["artist", "Venta De Artista", "2026-11-12T16:00:00Z"]]),
    ];
    const t = renderArtistSheet({ name: "Feid" }, s, NOW).join("\n");
    const heads = t.match(/^## 🎟️ .+$/gm)!;
    expect(heads).toEqual(["## 🎟️ Artist Presale", "## 🎟️ Ticketmaster Presale"]);
  });

  it("las preventas de promotora, recinto o telonero no llevan el registro del artista", () => {
    const s = [show("1", "GB", "London", "2027-07-01", [["unknown", "BST Presale", "2026-11-12T10:00:00Z"], ["unknown", "Support Presale", "2026-11-12T10:00:00Z"], ["unknown", "Depot Presale", "2026-11-12T10:00:00Z"], ["artist", "Artist Presale", "2026-11-11T10:00:00Z"]])];
    const extras = { signups: [{ url: "https://muse.os.fan/signup-embed", label: "Registro", city: null, localDate: null }] };
    const su = renderArtistSheet({ name: "Muse" }, s, NOW, extras).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su).toContain("**Artist Presale** → Sign up **[HERE](https://muse.os.fan/signup-embed)**");
    expect(su.match(/muse\.os\.fan/g)).toHaveLength(1);
    expect(su).toContain("**Support Presale** → Support act presale");
  });
});

describe("revisión 09:47 (10-11)", () => {
  it("paquetes VIP no son salidas de entradas; Banamex, Preferred Seating y Local dicen cómo se entra", () => {
    const s = [show("1", "MX", "Monterrey", "2027-06-07", [["card", "Preventa Banamex", "2026-11-12T16:00:00Z"], ["card", "Preventa Banamex Paquetes VIP", "2026-11-12T16:00:00Z"], ["unknown", "Preferred Seating Presale", "2026-11-12T16:00:00Z"], ["unknown", "Local Presale", "2026-11-12T16:00:00Z"]])];
    const t = renderArtistSheet({ name: "Feid" }, s, NOW).join("\n");
    expect(t).not.toContain("Paquetes VIP");
    expect(t).toContain("**Preventa Banamex** → Citibanamex card (Mexico)");
    expect(t).toContain("**Preferred Seating Presale** → Card preferred seating");
    expect(t).toContain("**Local Presale** → Local presale");
  });
  it("Platinum es la misma venta a precio dinámico (no se repite); Three+ dice cómo se entra", () => {
    const s = [show("1", "GB", "London", "2027-06-07", [["artist", "Artist Presale", "2026-11-12T10:00:00Z"], ["artist", "Artist Presale Platinum", "2026-11-12T10:00:00Z"], ["unknown", "Platinum Onsale", "2026-11-13T10:00:00Z"], ["telco", "Three+ Presale", "2026-11-12T10:00:00Z"]])];
    const t = renderArtistSheet({ name: "Fall Out Boy" }, s, NOW).join("\n");
    expect(t).not.toContain("Platinum");
    expect(t).toContain("**Three+ Presale** → Three customers (UK)");
  });
  it("bancos (HSBC, Citizens), sièges préférentiels, waitlist y redes dicen cómo se entra", () => {
    const s = [show("1", "MX", "Monterrey", "2027-06-07", [["unknown", "Gran Venta HSBC-Crédito y Débito", "2026-11-12T16:00:00Z"], ["unknown", "Citizens Bank Presale", "2026-11-12T16:00:00Z"], ["unknown", "Prévente Sièges Préférentiels", "2026-11-12T16:00:00Z"], ["unknown", "Waitlist Presale", "2026-11-12T16:00:00Z"], ["unknown", "Social Media Presale", "2026-11-12T16:00:00Z"]])];
    const t = renderArtistSheet({ name: "Gorillaz" }, s, NOW).join("\n");
    expect(t).toContain("**Gran Venta HSBC-Crédito y Débito** → HSBC card");
    expect(t).toContain("**Citizens Bank Presale** → Citizens Bank card");
    expect(t).toContain("**Prévente Sièges Préférentiels** → Card preferred seating");
    expect(t).toContain("**Social Media Presale** → Artist socials presale");
    expect(t).not.toContain("Sign-up or newsletter of **Waitlist**");
  });
  it("Billet Préférentiels Mastercard = Mastercard Preferred Tickets (un solo bloque, en inglés)", () => {
    const s = [
      show("1", "FR", "Paris", "2027-06-07", [["card", "Billet Préférentiels Mastercard", "2026-11-14T09:00:00Z"]]),
      show("2", "GB", "London", "2027-06-09", [["card", "Mastercard Preferred Tickets", "2026-11-14T10:00:00Z"]]),
    ];
    const heads = renderArtistSheet({ name: "Noah Kahan" }, s, NOW).join("\n").match(/^## 🎟️ .+$/gm);
    expect(heads).toEqual(["## 🎟️ Mastercard Preferred Tickets"]);
  });
});

describe("preventas de la prensa que la ficha no tiene", () => {
  it("Live Nation de U2 (no está en Ticketmaster); la Visa ya está; el Movistar Arena no es Movistar", async () => {
    const { uncoveredPresale } = await import("../src/presale");
    const labels = ["U2.com Subscriber Presale", "Visa Presale", "Venta general"];
    expect(uncoveredPresale("Preventa de Live Nation para U2 el jueves 12 a las 10:00", labels)).toBe("Live Nation");
    expect(uncoveredPresale("La preventa Visa de U2 empieza el martes", labels)).toBeNull();
    expect(uncoveredPresale("Dani Martín, preventa en el Movistar Arena", [])).toBeNull();
  });
});

describe("revisión 09:47 (13-11)", () => {
  it("un recinto con nombre de banco es preventa del recinto, no de tarjeta", () => {
    const s = [show("1", "US", "San Antonio", "2027-05-01", [["card", "Frost Bank Center Presale", "2026-11-14T15:00:00Z"]])];
    const t = renderArtistSheet({ name: "Deftones" }, s, NOW).join("\n");
    expect(t).toContain("**Frost Bank Center Presale** → Venue sign-up or newsletter");
    expect(t).not.toContain("tarjeta indicada");
  });
});

describe("revisión 17:47 (13-11)", () => {
  it("una errata en la etiqueta (Offical) no duplica la preventa; el título no lleva espacios de más", () => {
    const s = [
      show("1", "US", "Austin", "2027-05-01", [["artist", "Official Artist Presale - Day 2", "2026-11-14T15:00:00Z"]], { name: "Monster Jam 2027" }),
      show("2", "US", "Dallas", "2027-05-03", [["artist", "Offical Artist Presale - Day 2", "2026-11-14T15:00:00Z"]], { name: "Monster Jam 2027" }),
    ];
    const t = renderArtistSheet({ name: "Monster Jam" }, s, NOW).join("\n");
    expect(t.match(/^## 🎟️ .*Day 2$/gm)).toHaveLength(1);
    expect(t).toContain("# <a:Koyrax11:1400819770852642917> Monster Jam — 2027");
  });
});


describe("artistas ⭐: solo conciertos en España (2026-11-15)", () => {
  const list = [
    show("1", "ES", "Madrid", "2027-05-01", [["general", "Venta general", "2026-11-20T09:00:00Z"]]),
    show("2", "GB", "London", "2027-05-03", [["general", "Venta general", "2026-11-20T10:00:00Z"]]),
  ];
  it("⭐ se queda solo con España; ⭐⭐ y ⭐⭐⭐ con todo", () => {
    expect(sheetShows("X", list, 1).map((s) => s.venue.country)).toEqual(["ES"]);
    expect(sheetShows("X", list, 2).map((s) => s.venue.country)).toEqual(["ES", "GB"]);
    expect(sheetShows("X", [list[1]!], 1)).toEqual([]);
    expect(renderArtistSheet({ name: "X", tier: 1 }, list, NOW).join("\n")).not.toContain("London");
  });
  it("sin avisos de ⭐ fuera de España", async () => {
    const { detectAlerts } = await import("../src/changes");
    const ctx = (tier: 1 | 2) => ({ bootstrap: false, knownDatesInCountry: 0, artistName: "X", tier, now: NOW });
    expect(detectAlerts(null, list[1]!, ctx(1))).toEqual([]);
    expect(detectAlerts(null, list[1]!, ctx(2)).length).toBeGreaterThan(0);
    expect(detectAlerts(null, list[0]!, ctx(1)).length).toBeGreaterThan(0);
  });
});

describe("revisión 17:47 (16-11)", () => {
  it("el listado «Mastercard Preferred» de una fecha no es el enlace de las entradas normales; «+ TBA» no es título", () => {
    const base = show("1", "IT", "Firenze", "2027-06-26", [["general", "Venta generale", "2026-11-20T09:00:00Z"]], { name: "Evanescence + TBA", url: "https://www.ticketmaster.it/biglietti/evanescence-firenze-26-06-2027/event/98jswvq485vh" });
    const mc = { ...base, sourceId: "2", url: `${base.url}/mastercard-preferred`, venue: { ...base.venue, tmId: "V2" } };
    expect(sheetShows("Evanescence", [base, mc]).map((s) => s.sourceId)).toEqual(["1"]);
    expect(renderArtistSheet({ name: "Evanescence", tier: 2 }, [base, mc], NOW)[0]).toMatch(/^# Evanescence ⭐⭐/);
  });
});

describe("revisión 09:47 (18-11)", () => {
  it("las preventas por nivel de socio (Gold/Turquoise Reward) son del programa de puntos del casino o recinto", () => {
    const s = [show("1", "US", "Albuquerque", "2027-05-01", [["unknown", "Gold/Turquoise Reward Presale", "2026-11-20T16:00:00Z"]])];
    expect(renderArtistSheet({ name: "The Temptations", tier: 2 }, s, NOW).join("\n")).toContain("**Gold/Turquoise Reward Presale** → Members of the casino or venue points programme");
  });
});

describe("revisión 17:47 (18-11)", () => {
  it("un listado de paquetes con guion («- Ultimate Bar Packages») no es la fecha normal", async () => {
    const { isPackageName } = await import("../src/ticketmaster");
    expect(isPackageName("Amex Presents BST Hyde Park - Raye - Ultimate Bar Packages")).toBe(true);
    expect(isPackageName("U2: The Greatest Show On Earth World Tour")).toBe(false);
    expect(isPackageName("Foo Fighters - Take Cover Tour 2027")).toBe(false);
  });
});

describe("revisión 09:47 (20-11)", () => {
  it("el nombre del artista con «The» delante no se repite como título", () => {
    const s = [show("1", "GB", "Belfast", "2027-02-21", [["general", "Venta general", "2026-11-27T10:00:00Z"]], { name: "The Harlem Globetrotters" })];
    expect(renderArtistSheet({ name: "Harlem Globetrotters", tier: 2 }, s, NOW)[0]).toMatch(/^# Harlem Globetrotters ⭐⭐/);
  });
});


describe("revisión 17:47 (20-11)", () => {
  const tulsa = (id: string, date: string) => show(id, "US", "Tulsa", date, [["artist", "Artist Presale", "2026-11-21T15:00:00Z"]], { name: "Tame Impala" });
  const seated = (n: number, localDate: string | null) => ({ url: `https://link.seated.com/${n}`, label: "Seated", city: "Tulsa", localDate });
  const signup = (signups: ReturnType<typeof seated>[]) =>
    renderArtistSheet({ name: "Tame Impala" }, [tulsa("t2", "2027-02-11")], NOW, { signups }).find((m) => m.startsWith("## 📝 Sign up"))!;
  it("un registro de otra fecha en la misma ciudad no vale para esta preventa", () => {
    const su = signup([seated(1, "2027-02-10"), seated(2, "2027-02-10")]);
    expect(su).not.toContain("link.seated.com");
    expect(su).toContain("sign-up not found yet");
  });
  it("los de su fecha sí, y sin repetir la misma etiqueta", () => {
    const su = signup([seated(1, "2027-02-10"), seated(3, "2027-02-11"), seated(4, "2027-02-11")]);
    expect(su).toContain("Sign up **[HERE](https://link.seated.com/3)**");
    expect(su).not.toContain("seated.com/1");
  });
  it("la ciudad sin espacios sobrantes", () => {
    const s = show("lv", "US", "Las Vegas ", "2027-05-22", [["general", "Venta general", "2026-11-21T18:00:00Z"]]);
    expect(renderArtistSheet({ name: "Shaun Cassidy" }, [s], NOW).join("\n")).toContain("[Las Vegas · Sat 22 May 2027]");
  });
});

describe("revisión 09:47 (21-11)", () => {
  it("el título quita el patrocinador («X presents») y el nombre del artista al final", () => {
    const s = [show("b", "GB", "London", "2027-07-03", [["general", "Venta general", "2026-11-27T10:00:00Z"]], { name: "American Express presents BST Hyde Park - Billie Eilish" })];
    expect(renderArtistSheet({ name: "Billie Eilish", tier: 2 }, s, NOW)[0]).toMatch(/^# Billie Eilish — BST Hyde Park ⭐⭐\n/);
  });
});

describe("revisión 17:47 (24-11)", () => {
  it("la misma fecha y ciudad listada dos veces (otra fuente, otro id de recinto) sale una sola vez: la que trae las preventas", () => {
    const ghost = show("Z7r", "US", "Baltimore", "2027-08-20", [["general", "Venta general", "2027-01-31T15:00:00Z"]], { name: "U2 w/ Stephen Wilson Jr." });
    const real = show("1A4", "US", "Baltimore", "2027-08-20", [["unknown", "U2.com Subscriber Presale", "2026-11-30T15:00:00Z"], ["card", "Visa Presale", "2026-12-02T15:00:00Z"], ["general", "Venta general", "2026-11-27T15:00:00Z"]]);
    expect(sheetShows("U2", [ghost, real]).map((s) => s.sourceId)).toEqual(["1A4"]);
    expect(sheetShows("U2", [real, ghost]).map((s) => s.sourceId)).toEqual(["1A4"]);
  });
});

describe("revisión 17:47 (24-11): preventas de suscriptores de la web del artista", () => {
  const u2 = (id: string, city: string, label: string, at: string) => show(id, "US", city, "2027-08-13", [["unknown", label, at], ["general", "Venta general", "2026-12-04T15:00:00Z"]]);
  const msgs = renderArtistSheet({ name: "U2", tier: 3 }, [
    u2("m", "Miami", "U2.com Subscriber Presale:The Hype Group", "2026-12-01T15:00:00Z"),
    u2("a", "Atlanta", "U2.com Presale: Hype Group", "2026-12-01T15:00:00Z"),
    u2("b", "Baltimore", "U2.com Subscriber Presale: Hype Group", "2026-12-01T15:00:00Z"),
  ], NOW, { homepage: "https://www.u2.com/" });
  const all = msgs.join("\n");
  it("son del club de fans del artista, no de un recinto o socio", () => {
    expect(all).not.toContain("recinto, promotora o socio");
    expect(all).toContain("official website](https://www.u2.com/)");
  });
  it("las variantes de la misma preventa van en un solo bloque", () => expect(all.match(/^## 🎟️ .*Hype Group/gm)).toHaveLength(1));
});

describe("revisión 17:47 (24-11): venta general anterior a sus preventas", () => {
  const balt = show("b", "US", "Baltimore", "2027-08-20", [
    ["general", "Venta general", "2026-11-27T15:00:00Z"],
    ["card", "Visa Presale", "2026-12-02T15:00:00Z"],
    ["artist", "Artist Presale", "2026-12-03T15:00:00Z"],
  ]);
  it("una venta general que Ticketmaster pone antes de las preventas del artista o de tarjeta no las borra", () => {
    const after = new Date("2026-11-28T12:00:00Z");
    expect(actionableSales(balt, after).map((w) => w.label)).toEqual(["Visa Presale", "Artist Presale"]);
  });
  it("las promociones tras la venta general siguen sin contar", () => {
    const promo = show("h", "US", "Chicago", "2027-01-22", [["general", "Venta general", "2026-10-30T15:00:00Z"], ["unknown", "Black Friday/Cyber Monday Deal", "2026-11-27T16:00:00Z"]]);
    expect(actionableSales(promo, NOW)).toEqual([]);
  });
  it("«I2.com» (errata de Ticketmaster) va con la preventa de suscriptores de la web del artista", () => {
    const u2 = (id: string, city: string, label: string) => show(id, "US", city, "2027-08-13", [[ "unknown", label, "2026-11-30T15:00:00Z"], ["general", "Venta general", "2026-12-04T15:00:00Z"]]);
    const all = renderArtistSheet({ name: "U2", tier: 3 }, [u2("m", "Miami", "U2.com Subscriber Presale:Feedback Group"), u2("a", "Arlington", "I2.com Subscriber Presale:Feedback Group")], NOW, { homepage: "https://www.u2.com/" }).join("\n");
    expect(all.match(/^## 🎟️ .*Feedback Group/gm)).toHaveLength(1);
    expect(all).not.toContain("recinto, promotora o socio");
  });
});

describe("revisión 17:47 (24-11): preventa con su propio enlace de registro", () => {
  it("no dice además «sign-up not found yet»", () => {
    const s = show("m", "US", "Miami", "2027-08-13", [["artist", "Artist Presale", "2026-12-03T15:00:00Z"]]);
    s.sales[0]!.url = "https://signup.livenation.com/u2";
    const su = renderArtistSheet({ name: "U2", tier: 3 }, [s], NOW, { homepage: "https://www.u2.com/" }).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su).toContain("[presale link](https://signup.livenation.com/u2)");
    expect(su).not.toContain("no localizado");
  });
});

describe("revisión 09:47 (25-11)", () => {
  it("un concierto de otro artista en el que solo es telonero no va en su ficha", () => {
    const own = show("own", "GB", "Manchester", "2027-06-22", [["general", "Venta general", "2026-11-27T10:00:00Z"]], { name: "The Cardigans", url: "https://www.ticketmaster.co.uk/the-cardigans-manchester-22-06-2027/event/1" });
    const support = show("msp", "GB", "Cardiff", "2027-06-19", [["general", "Venta general", "2026-11-27T10:00:00Z"]], {
      name: "Manic Street Preachers",
      url: "https://www.ticketmaster.co.uk/manic-street-preachers-cardiff-19-06-2027/event/2",
      attractionIds: ["K1", "K2", "K3", "K4", "K5"],
    });
    expect(sheetShows("The Cardigans", [own, support]).map((s) => s.sourceId)).toEqual(["own"]);
  });
});

describe("revisión 09:47 (25-11): deporte", () => {
  it("un partido con dos equipos sigue en la ficha aunque no nombre la entidad seguida", () => {
    const game = show("nfl", "GB", "London", "2027-10-10", [["general", "Venta general", "2026-12-01T10:00:00Z"]], {
      name: "Chicago Bears vs Detroit Lions",
      url: "https://www.ticketmaster.co.uk/chicago-bears-v-detroit-lions-london/event/3",
      attractionIds: ["T1", "T2"],
      segment: "Sports",
    });
    expect(sheetShows("NFL", [game]).map((s) => s.sourceId)).toEqual(["nfl"]);
  });
});

describe("Sign up reestructurado (25-11)", () => {
  const ca = (id: string, city: string, cc: string, date: string) =>
    show(id, cc, city, date, [["artist", "Artist Presale", "2026-12-02T09:00:00Z"], ["platform", "Spotify Presale", "2026-12-03T11:00:00Z"], ["general", "Venta general", "2026-12-04T09:00:00Z"]], { name: "Chase Atlantic" });
  const msgs = renderArtistSheet({ name: "Chase Atlantic", tier: 2 }, [ca("k", "Köln", "DE", "2027-04-16"), ca("m", "München", "DE", "2027-04-15")], NOW, {
    homepage: "https://www.chaseatlantic.com/",
    signups: [
      { url: "https://drop.cobrand.com/d/ChaseAtlantic/dontlookdowneuuk2027", label: "Cobrand (registro)", city: null, localDate: null },
      { url: "https://signup.livenation.com/chaseatlantic", label: "Live Nation (registro)", city: null, localDate: null },
      { url: "https://link.seated.com/abc", label: "Seated", city: "Köln", localDate: "2027-04-16" },
    ],
  });
  const su = msgs.find((m) => m.startsWith("## 📝 Sign up"))!;
  it("la preventa del artista lleva su registro de esa fecha y los generales del artista, una vez cada uno", () => {
    const line = su.split("\n").find((l) => l.startsWith("**Artist Presale**"))!;
    expect(line.match(/drop\.cobrand\.com/g)).toHaveLength(1);
    expect(line.match(/signup\.livenation\.com/g)).toHaveLength(1);
    expect(line.match(/link\.seated\.com/g)).toHaveLength(1);
    expect(su).not.toContain("Otros registros");
  });
  it("sin preventa del artista, los registros encontrados no se pierden: van en «Otros registros abiertos»", () => {
    const only = show("c", "DE", "Köln", "2027-04-16", [["platform", "Spotify Presale", "2026-12-03T11:00:00Z"], ["general", "Venta general", "2026-12-04T09:00:00Z"]], { name: "Chase Atlantic" });
    const s2 = renderArtistSheet({ name: "Chase Atlantic", tier: 2 }, [only], NOW, {
      signups: [{ url: "https://drop.cobrand.com/d/ChaseAtlantic/x", label: "Cobrand (registro)", city: null, localDate: null }],
    }).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(s2).toContain("**Other open sign-ups:** [Cobrand (registro)](https://drop.cobrand.com/d/ChaseAtlantic/x)");
  });
  it("«Request»/sorteo: se explica que metes la tarjeta y solo te cobran si te toca", () => {
    const req = show("r", "GB", "London", "2027-07-01", [["lottery", "Ticket Request", "2026-12-01T10:00:00Z"]]);
    const all = renderArtistSheet({ name: "U2", tier: 3 }, [req], NOW).join("\n");
    expect(all).toContain("if you win, you are charged");
  });
  it("«Request» y «random draw» se clasifican como sorteo", async () => {
    const { classifySaleLabel } = await import("../src/presale");
    expect(classifySaleLabel("Ticket Request").kind).toBe("lottery");
    expect(classifySaleLabel("Random Selection Draw").kind).toBe("lottery");
  });
});

describe("promotoras del Reino Unido (25-11)", () => {
  it("Metropolis, Kilimanjaro, DHP, Academy Music Group, Cuffe & Taylor: registro en su boletín, con enlace", () => {
    const labels = ["Metropolis Presale", "Kilimanjaro Presale", "DHP Presale", "Academy Music Group Presale", "Cuffe & Taylor Presale"];
    const s = show("o2", "GB", "London", "2027-04-26", labels.map((l): [string, string, string] => ["unknown", l, "2026-11-26T10:00:00Z"]));
    const su = renderArtistSheet({ name: "Steve Lacy", tier: 2 }, [s], NOW).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su).toContain("**Metropolis Presale** → Metropolis Music newsletter (promoter)");
    expect(su).toContain("metropolismusic.com");
    expect(su).toContain("kilimanjarolive.co.uk");
    expect(su).toContain("dhpfamily.com");
    expect(su).toContain("academymusicgroup.com");
    expect(su).toContain("cuffeandtaylor.com");
    expect(su).not.toContain("recinto, promotora o socio");
  });
});

describe("fichas de los ascendidos (25-11)", () => {
  it("título con raya larga: sin raya doble", () => {
    const s = [show("c", "DE", "Köln", "2027-04-16", [["general", "Venta general", "2026-12-04T09:00:00Z"]], { name: "Chase Atlantic — DON’T LOOK DOWN TOUR" })];
    expect(renderArtistSheet({ name: "Chase Atlantic", tier: 2 }, s, NOW)[0]).toMatch(/^# Chase Atlantic — DON’T LOOK DOWN TOUR ⭐⭐\n/);
  });
  it("«With Guests X + Y» no es título de gira", () => {
    const s = [show("t", "GB", "London", "2027-06-01", [["general", "Venta general", "2026-12-04T09:00:00Z"]], { name: "Two Door Cinema Club - With Guests Friendly Fires + Danny Griffiths" })];
    expect(renderArtistSheet({ name: "Two Door Cinema Club", tier: 2 }, s, NOW)[0]).toMatch(/^# Two Door Cinema Club ⭐⭐\n/);
  });
  it("la misma fecha listada aparte para una preventa (…/event/id/mastercard-presale) se junta con la normal", () => {
    const base = show("it1", "IT", "Milano", "2027-04-13", [["general", "Venta general", "2026-12-04T09:00:00Z"]], { name: "Chase Atlantic", url: "https://www.ticketmaster.it/biglietti/x/event/ifogf6viyn45", venue: { tmId: "V1", name: "Unipol Dome", city: "Milano", country: "IT", tz: "Europe/Rome" } });
    const mc = show("it2", "IT", "Milano", "2027-04-13", [["card", "Mastercard Presale", "2026-12-02T09:00:00Z"]], { name: "Chase Atlantic", url: "https://www.ticketmaster.it/biglietti/x/event/ifogf6viyn45/mastercard-presale", venue: { tmId: "V2", name: "Unipol Dome", city: "Milano", country: "IT", tz: "Europe/Rome" } });
    const got = sheetShows("Chase Atlantic", [mc, base]);
    expect(got.map((s) => s.url)).toEqual(["https://www.ticketmaster.it/biglietti/x/event/ifogf6viyn45"]);
    expect(got[0]!.sales.map((w) => w.label).sort()).toEqual(["Mastercard Presale", "Venta general"]);
  });
  it("OVO y Gigs in Scotland dicen cómo se entra", () => {
    const s = show("g", "GB", "Glasgow", "2027-05-10", [["unknown", "OVO Presale", "2026-12-03T10:00:00Z"], ["unknown", "Gigs in Scotland Presale", "2026-12-03T10:00:00Z"]], { name: "Chase Atlantic" });
    const su = renderArtistSheet({ name: "Chase Atlantic", tier: 2 }, [s], NOW).find((m) => m.startsWith("## 📝 Sign up"))!;
    expect(su).toContain("**OVO Presale** → OVO venues newsletter");
    expect(su).toContain("gigsinscotland.com");
  });
});

describe("revisión del propietario (07-12)", () => {
  const s = show("b", "US", "Atlanta", "2027-04-01", [
    ["promoter", "Live Nation Presale", "2027-01-26T15:00:00Z"],
    ["platform", "SiriusXM Presale", "2027-01-26T15:00:00Z"],
    ["unknown", "Live Nation & SiriusXM Presale", "2027-01-26T15:00:00Z"],
    ["fanclub", "Fan Club Presale", "2027-01-25T15:00:00Z"],
    ["general", "Venta general", "2027-01-27T15:00:00Z"],
  ], { name: "Bon Jovi" });
  const t = renderArtistSheet({ name: "Bon Jovi", tier: 2 }, [s], NOW).join("\n");
  it("todas las categorías en la cabecera, con «Not Confirmed Yet» si falta el dato", () => {
    for (const k of ["**General Sale:** <t:", "**Risk:** 🟡 3 / 5", "**Difficulty To Get Tickets:** Not Confirmed Yet", "**Prices:** Not Confirmed Yet", "**Capacity:** Not Confirmed Yet", "**Estimated Resale:** Not Confirmed Yet"]) expect(t).toContain(k);
    expect(t).toMatch(/^# Bon Jovi ⭐⭐\n/);
    expect(t).not.toContain("info only");
  });
  it("sin la línea combinada si cada preventa ya tiene la suya; fan club avisa de la cuota", () => {
    expect(t).not.toContain("**Live Nation & SiriusXM Presale** →");
    expect(t).toContain("**SiriusXM Presale** →");
    expect(t).toContain("💳 **Backstage with Bon Jovi** (from ≈ $55/year (check current tiers))");
    expect(renderArtistSheet({ name: "U2" }, [{ ...s, name: "U2" }], NOW).join("\n")).toContain("A more expensive subscription does NOT move you to Feedback");
  });
});
