/**
 * Calendario de ventas: recordatorios (T-24 h, T-1 h, T-10 min), resumen diario, "esta semana" y .ics.
 * Todo parte de las ventanas de venta futuras de las fichas activas. Funciones puras.
 */
import { countryName, flag } from "./sheet";
import { formatHHmm, LONDON, MADRID } from "./time";
import { KOYRAX } from "./brand";

export interface SaleSlot {
  artistId: string;
  artist: string;
  channelId: string | null;
  label: string;
  startsAt: string;
  dates: { city: string; country: string; localDate: string; url: string }[];
}

/** Sin "mañana a esta hora": de eso ya avisa el resumen diario de las 22:00. */
export const REMINDERS = [
  { key: "1h", ms: 3600_000, text: "in 1 hour" },
  { key: "10m", ms: 10 * 60_000, text: "in 10 minutes" },
] as const;

export const slotKey = (s: Pick<SaleSlot, "artistId" | "label" | "startsAt">) => `${s.artistId}|${s.label.toLowerCase()}|${s.startsAt}`;

/**
 * Recordatorios que tocan ahora: para cada venta, solo el más cercano ya alcanzado y no enviado. Los
 * anteriores no enviados se dan por enviados (no se manda "mañana" si quedan 5 minutos).
 */
export function remindersDue(slots: SaleSlot[], sent: Set<string>, now: Date): { slot: SaleSlot; reminder: (typeof REMINDERS)[number]; skip: string[] }[] {
  const out: { slot: SaleSlot; reminder: (typeof REMINDERS)[number]; skip: string[] }[] = [];
  for (const slot of slots) {
    const left = Date.parse(slot.startsAt) - now.getTime();
    if (left <= 0) continue;
    const reached = REMINDERS.filter((r) => left <= r.ms);
    const last = reached[reached.length - 1];
    if (!last) continue;
    const key = `${slotKey(slot)}|${last.key}`;
    if (sent.has(key)) continue;
    out.push({ slot, reminder: last, skip: reached.slice(0, -1).map((r) => `${slotKey(slot)}|${r.key}`) });
  }
  return out;
}

const cities = (s: SaleSlot) => [...new Map(s.dates.map((d) => [d.city, `${flag(d.country)} ${d.city}`])).values()].join(", ");
const chan = (s: SaleSlot) => (s.channelId ? ` → <#${s.channelId}>` : "");
const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: MADRID, weekday: "long", day: "numeric", month: "long" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: MADRID, year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * Un recordatorio para todas las ventas que empiezan a la misma hora: una línea por artista con sus
 * preventas, ciudades y canal. La hora va como marca de Discord (cada uno la ve en su zona).
 */
export function renderReminder(group: { slot: SaleSlot; labels: string[] }[], text: string): string {
  const at = group[0]!.slot.startsAt;
  const lines = group.map(({ slot, labels }) => `• **${slot.artist}** · ${labels.join(" · ")} · ${cities(slot)}${chan(slot)}`);
  return [`⏰ **${text[0]!.toUpperCase()}${text.slice(1)}** · <t:${Date.parse(at) / 1000}:F>`, ...lines].join("\n");
}

/** Ventas agrupadas por día (hora de Madrid), en orden. */
function byDay(slots: SaleSlot[]): [string, SaleSlot[]][] {
  const days = new Map<string, SaleSlot[]>();
  for (const s of [...slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const k = dayKey.format(new Date(s.startsAt));
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  return [...days];
}

/**
 * Una línea por artista y día: sus ventas a la misma hora juntas (etiquetas y ciudades sin repetir) y,
 * si tiene otra hora ese día, en la misma línea tras "—". Un país con varias horas ese día (EE. UU.,
 * Canadá: la misma venta a las 10:00 de cada zona) va en un solo tramo con su rango de horas y sin
 * ciudades (decisión del propietario, 2026-11-11). En orden por la primera hora.
 */
export function artistLines(list: SaleSlot[]): string[] {
  const byArtist = new Map<string, SaleSlot[]>();
  for (const s of list) byArtist.set(s.artistId, [...(byArtist.get(s.artistId) ?? []), s]);
  const hh = (t: string) => formatHHmm(t, MADRID);
  // Etiquetas sin repetir (las que solo cambian en ®/™ o espacios son la misma); se queda la primera.
  const uniq = (labels: string[]) => {
    const seen = new Map<string, string>();
    for (const l of labels) {
      const k = l.toLowerCase().replace(/[®™©]/g, "").replace(/\s+/g, " ").trim();
      if (!seen.has(k)) seen.set(k, l);
    }
    return [...seen.values()];
  };
  return [...byArtist.values()]
    .sort((a, b) => a.reduce((m, s) => (s.startsAt < m ? s.startsAt : m), a[0]!.startsAt).localeCompare(b.reduce((m, s) => (s.startsAt < m ? s.startsAt : m), b[0]!.startsAt)))
    .map((ss) => {
      ss = [...ss].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      // Horas por país: los que tienen más de una forman el tramo agrupado.
      const times = new Map<string, Set<string>>();
      for (const s of ss) for (const d of s.dates) times.set(d.country, (times.get(d.country) ?? new Set()).add(s.startsAt));
      const multi = [...times].filter(([, t]) => t.size > 1).map(([cc]) => cc);
      const lo = multi.length ? [...multi.flatMap((cc) => [...times.get(cc)!])].sort()[0]! : "";
      const hi = multi.length ? [...multi.flatMap((cc) => [...times.get(cc)!])].sort().at(-1)! : "";
      const grouped = new Set([...times].filter(([cc, t]) => multi.includes(cc) || (multi.length && [...t].every((x) => x >= lo && x <= hi))).map(([cc]) => cc));
      type Seg = { at: string; labels: string[]; places: string[] };
      const segs = new Map<string, Seg>();
      const seg = (at: string) => segs.get(at) ?? segs.set(at, { at, labels: [], places: [] }).get(at)!;
      for (const s of ss) {
        const own = s.dates.filter((d) => !grouped.has(d.country));
        if (own.length) {
          const g = seg(s.startsAt);
          g.labels.push(s.label);
          for (const d of own) g.places.push(`${flag(d.country)} ${d.city}`);
        }
        if (s.dates.some((d) => grouped.has(d.country))) seg(lo).labels.push(s.label);
      }
      if (grouped.size) {
        const g = seg(lo);
        for (const cc of [...grouped].sort((a, b) => [...times.get(a)!].sort()[0]!.localeCompare([...times.get(b)!].sort()[0]!))) {
          const t = [...times.get(cc)!].sort();
          g.places.push(`${flag(cc)} ${countryName(cc)} ${t.length > 1 ? `${hh(t[0]!)}–${hh(t.at(-1)!)}` : hh(t[0]!)}`);
        }
      }
      const parts = [...segs.values()]
        .sort((a, b) => a.at.localeCompare(b.at))
        .map((g) => {
          const places = [...new Set(g.places)];
          const shown = places.length > 6 ? `${places.slice(0, 6).join(", ")} and ${places.length - 6} more` : places.join(", ");
          return `\`${hh(g.at)}\` ${uniq(g.labels).join(" · ")} · ${shown}`;
        });
      const [first, ...rest] = parts;
      const head = first!.replace(/^(`[^`]+`) /, `$1 **${ss[0]!.artist}** · `);
      return [head, ...rest].join(" — ") + chan(ss[0]!);
    });
}

/**
 * Línea compacta por artista (decisión del propietario, 01-12): solo las horas de sus ventas de ese día y
 * su canal, «`09:00/10:30/11:00` #🟡「04-12」meshuggah». Sin preventas, ciudades ni países.
 */
export function compactLines(list: SaleSlot[]): string[] {
  const byArtist = new Map<string, SaleSlot[]>();
  for (const s of list) byArtist.set(s.channelId ?? s.artistId, [...(byArtist.get(s.channelId ?? s.artistId) ?? []), s]);
  return [...byArtist.values()]
    .map((ss) => {
      const times = [...new Set(ss.map((s) => s.startsAt).sort().map((t) => formatHHmm(t, MADRID)))];
      const first = ss.map((s) => s.startsAt).sort()[0]!;
      const who = ss[0]!.channelId ? `<#${ss[0]!.channelId}>` : `**${ss[0]!.artist}**`;
      return { first, line: `\`${times.join("/")}\` ${who}` };
    })
    .sort((a, b) => a.first.localeCompare(b.first))
    .map((x) => x.line);
}

/** Día (YYYY-MM-DD en Madrid) siguiente al de `now`. */
export function tomorrowIn(now: Date): string {
  const today = dayKey.format(now);
  return new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Daily Release (22:01): solo las ventas de mañana, una línea por artista; si no hay, día de descanso. */
export function renderDigest(slots: SaleSlot[], now: Date): string[] {
  const day = tomorrowIn(now);
  const next = slots.filter((s) => dayKey.format(new Date(s.startsAt)) === day && Date.parse(s.startsAt) > now.getTime());
  const title = `# 🌙 Daily Release · ${dayFmt.format(new Date(`${day}T12:00:00Z`))}`;
  if (!next.length) return [`${title}\n😴 **Rest day** — no presales or sales tomorrow. Recharge, the next drops are coming.`];
  return packText([title, compactLines(next).join("\n")]);
}

/** Weekly (domingos 19:00): las ventas de los 7 días siguientes, por día y con una línea por artista. */
export function renderWeek(slots: SaleSlot[], now: Date): string[] {
  const from = tomorrowIn(now);
  const to = new Date(Date.parse(`${from}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  const next = slots.filter((s) => {
    const d = dayKey.format(new Date(s.startsAt));
    return d >= from && d <= to && Date.parse(s.startsAt) > now.getTime();
  });
  const parts = [`# 🗓️ Weekly · ${dayFmt.format(new Date(`${from}T12:00:00Z`))} – ${dayFmt.format(new Date(`${to}T12:00:00Z`))}`];
  if (!next.length) parts.push("😴 Quiet week — no presales or sales in sight yet.");
  for (const [, list] of byDay(next)) parts.push([`## ${dayFmt.format(new Date(list[0]!.startsAt))}`, ...compactLines(list)].join("\n"));
  parts.push("-# Madrid time · Koyrax");
  return packText(parts);
}

/**
 * Empaqueta bloques en mensajes de ≤ max caracteres: entre bloques (días) una línea en blanco y, si un
 * día no cabe entero, se parte por líneas sin huecos entre ellas (como un día corto).
 */
function packText(blocks: string[], max = 1900): string[] {
  const pieces = blocks.flatMap((b) => {
    if (b.length <= max) return [b];
    const parts: string[] = [];
    let cur = "";
    for (const line of b.split("\n")) {
      if (cur && cur.length + 1 + line.length > max) {
        parts.push(cur);
        cur = line;
      } else cur = cur ? `${cur}\n${line}` : line;
    }
    if (cur) parts.push(cur);
    return parts;
  });
  const out: string[] = [];
  let cur = "";
  for (const b of pieces) {
    const add = cur ? `\n\n${b}` : b;
    if (cur && cur.length + add.length > max) {
      out.push(cur);
      cur = b;
    } else cur += add;
  }
  if (cur) out.push(cur);
  return out;
}

const icsText = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function fold75(line: string): string {
  // Plegado de líneas .ics por puntos de código (nunca parte un emoji) y con margen para UTF-8.
  const cps = Array.from(line);
  const out: string[] = [];
  for (let i = 0; i < cps.length; i += i === 0 ? 60 : 59) out.push((i === 0 ? "" : " ") + cps.slice(i, i + (i === 0 ? 60 : 59)).join(""));
  return out.join("\r\n");
}

/** Calendario suscribible: una entrada de 15 min por venta, con aviso 10 min antes. */
export function toIcs(slots: SaleSlot[], now: Date): string {
  const stamp = icsDate(now.toISOString());
  const events = slots.map((s) => {
    const end = new Date(Date.parse(s.startsAt) + 15 * 60_000).toISOString();
    const desc = [`${s.label} · ${s.artist}`, ...s.dates.map((d) => `${d.city} ${d.localDate}: ${d.url}`)].join("\n");
    return [
      "BEGIN:VEVENT",
      `UID:${icsText(slotKey(s)).replace(/[^A-Za-z0-9@._-]/g, "-")}@gira`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(s.startsAt)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsText(`🎟️ ${s.artist} · ${s.label}`)}`,
      `DESCRIPTION:${icsText(desc)}`,
      ...(s.dates[0] ? [`URL:${s.dates[0].url}`] : []),
      "BEGIN:VALARM",
      "TRIGGER:-PT10M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`${s.artist} · ${s.label} en 10 minutos`)}`,
      "END:VALARM",
      "END:VEVENT",
    ];
  });
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Koyrax//Radar personal//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Koyrax · preventas",
    "X-WR-TIMEZONE:Europe/Madrid",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    ...events.flat(),
    "END:VCALENDAR",
  ]
    .map(fold75)
    .join("\r\n");
}

/**
 * Mensaje de cierre de semana (domingos, anuncios generales, con @everyone): tono cercano, como el
 * propietario, con lo que viene. Varía la frase de entrada según la semana del año.
 */
export function renderWeeklyThanks(stats: { salesNext7: number; artists: number; drops: number; topArtists: string[] }, now: Date): string {
  const intros = [
    "Thank you all for another week with Koyrax 🙏 We keep pushing the project forward and this is just the start.",
    "Another week done — thanks to everyone who's been here with us 💙 Koyrax is back and stronger every week.",
    "Huge thanks to the whole community for this week 🙌 We're back on the Koyrax project, full speed.",
    "Weekend recap time! Thanks for being part of Koyrax — every week we bring more info so you can cop and flip smarter 🚀",
  ];
  const week = Math.floor(now.getTime() / (7 * 86_400_000));
  const lines = [
    "@everyone",
    `# ${KOYRAX.title} WEEKLY UPDATE ${KOYRAX.title}`,
    intros[week % intros.length]!,
    "",
    `${KOYRAX.bullet} **${stats.salesNext7}** ticket sales coming in the next 7 days across **${stats.artists}** artists`,
    ...(stats.topArtists.length ? [`${KOYRAX.bullet} Keep an eye on: **${stats.topArtists.slice(0, 5).join("**, **")}**`] : []),
    ...(stats.drops ? [`${KOYRAX.bullet} **${stats.drops}** sneaker & collectible drops tracked`] : []),
    `${KOYRAX.bullet} Check the **Weekly** and **Daily Release** channels so you don't miss anything`,
    "",
    `${KOYRAX.done} Let's have a great week — Koyrax Team`,
  ];
  return lines.join("\n");
}
