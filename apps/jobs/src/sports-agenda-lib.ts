/** Agenda de entradas de deporte (fútbol, F1, tenis): textos para los canales. Funciones puras. */

export const CLUBS: { id: number; name: string; tickets: string }[] = [
  { id: 86, name: "Real Madrid", tickets: "https://www.realmadrid.com/es-ES/entradas" },
  { id: 81, name: "FC Barcelona", tickets: "https://www.fcbarcelona.es/es/entradas" },
  { id: 78, name: "Atlético de Madrid", tickets: "https://www.atleticodemadrid.com/entradas" },
];

const COMP: Record<string, string> = { PD: "LaLiga", CL: "Champions League", CDR: "Copa del Rey", SA: "Supercopa", EL: "Europa League" };
const ts = (iso: string, style = "f") => `<t:${Math.floor(Date.parse(iso) / 1000)}:${style}>`;

export type FdMatch = { id: number; utcDate: string; competition?: { code?: string; name?: string }; homeTeam?: { id?: number; name?: string; shortName?: string }; awayTeam?: { id?: number; name?: string; shortName?: string } };

/** Próximos partidos de los clubes seguidos, sin repetir (un Madrid–Atleti sale una vez). */
export function footballLines(matches: FdMatch[], max = 12): string[] {
  const seen = new Set<number>();
  return [...matches]
    .filter((m) => !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => a.utcDate.localeCompare(b.utcDate))
    .slice(0, max)
    .map((m) => {
      const home = CLUBS.find((c) => c.id === m.homeTeam?.id);
      const ours = home ?? CLUBS.find((c) => c.id === m.awayTeam?.id);
      const comp = COMP[m.competition?.code ?? ""] ?? m.competition?.name ?? "";
      const where = home ? "home" : "away (away tickets via the club)";
      return `${ts(m.utcDate)} · **${m.homeTeam?.shortName ?? m.homeTeam?.name} – ${m.awayTeam?.shortName ?? m.awayTeam?.name}** · ${comp} · ${where}${ours ? ` · [Tickets](${ours.tickets})` : ""}`;
    });
}

export type F1Race = { raceName: string; date: string; time?: string; Circuit?: { circuitName?: string; Location?: { locality?: string; country?: string } } };

/** Próximas carreras de F1 con el enlace de la tienda oficial de entradas. */
export function f1Lines(races: F1Race[], now: Date, max = 8): string[] {
  return races
    .filter((r) => Date.parse(`${r.date}T${r.time ?? "12:00:00Z"}`) > now.getTime())
    .slice(0, max)
    .map((r) => {
      const key = r.raceName.replace(/ Grand Prix$/, "");
      const name = key !== r.raceName ? `${key} GP` : r.raceName;
      const place = [r.Circuit?.Location?.locality, r.Circuit?.Location?.country].filter(Boolean).join(", ");
      return `${ts(`${r.date}T${r.time ?? "12:00:00Z"}`, "D")} · **${name}** · ${place} · [Tickets](https://tickets.formula1.com/en)`;
    });
}

/** Grandes torneos de tenis: cuándo se juegan y dónde se compran (las ventas nuevas llegan por la vigilancia de sus webs). */
export const TENNIS: { name: string; when: string; where: string; tickets: string }[] = [
  { name: "Australian Open", when: "January", where: "Melbourne", tickets: "https://ausopen.com/tickets" },
  { name: "Mutua Madrid Open", when: "late April", where: "Madrid (Caja Mágica)", tickets: "https://mutuamadridopen.com/entradas/" },
  { name: "Internazionali d'Italia", when: "May", where: "Rome", tickets: "https://www.internazionalibnlditalia.com/en/tickets" },
  { name: "Roland-Garros", when: "late May", where: "Paris", tickets: "https://www.rolandgarros.com/en-us/page/tickets" },
  { name: "Wimbledon", when: "late June", where: "London (public ballot)", tickets: "https://www.wimbledon.com/en_GB/tickets/index.html" },
  { name: "US Open", when: "late August", where: "New York", tickets: "https://www.usopen.org/en_US/tickets/index.html" },
  { name: "Nitto ATP Finals", when: "November", where: "Turin", tickets: "https://www.nittoatpfinals.com/en/tickets" },
];
export const tennisLines = () => TENNIS.map((t) => `**${t.name}** · ${t.when} · ${t.where} · [Tickets](${t.tickets})`);
