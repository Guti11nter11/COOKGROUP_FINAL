/**
 * Marca Koyrax: los emojis animados del servidor de Koyrax (el bot está en él, así que puede usarlos en
 * cualquier servidor) y el formato de sus tarjetas (embed color #0D85C9, pie «Koyrax Community»).
 * Ids sacados con el trabajo «Emojis de marca Koyrax» (.github/workflows/brand-emojis.yml).
 */
export const KOYRAX = {
  name: "Koyrax",
  /** Color de las tarjetas (#0D85C9). */
  color: 0x0d85c9,
  footer: "Koyrax Community",
  /** A los dos lados del título (Koyrax11). */
  title: "<a:Koyrax11:1400819770852642917>",
  /** «Exclusive Koyrax» y «Drop Times & Links» (Koyrax8). */
  exclusive: "<a:Koyrax8:1400819784194592818>",
  /** Antes de la venta general (Koyrax2). */
  sale: "<:Koyrax2:1400819765798375465>",
  /** Antes de RESELL LINKS / SIGN UP LINK (Koyrax20). */
  links: "<a:Koyrax20:1396855304318091437>",
  /** Al empezar una línea destacada (Koyrax16). */
  point: "<a:Koyrax16:1400819749457362954>",
  /** Viñeta (Koyrax21, antes KRX3). */
  bullet: "<a:Koyrax21:1393921472501911572>",
  /** Cierre (Koyrax18). */
  done: "<a:Koyrax18:1400819744189186078>",
} as const;

/** Tarjeta de Discord (embed) con el formato de Koyrax. */
export interface KoyraxEmbed {
  title: string;
  description: string;
  color: number;
  footer: { text: string };
  url?: string;
  thumbnail?: { url: string };
  timestamp?: string;
}

/** Riesgo 1-5 según la reventa estimada (×): cuanto más se multiplica, menos riesgo de perder dinero. */
export function riskFromMultiplier(low: number | null | undefined, high?: number | null): number {
  if (low == null) return 3;
  const mid = high != null ? (low + high) / 2 : low;
  return mid >= 2.2 ? 1 : mid >= 1.7 ? 2 : mid >= 1.3 ? 3 : mid >= 1.1 ? 4 : 5;
}

/**
 * Escala de colores (decisión del propietario, 07-12): 🟢 muy bueno, 🟢🟡 bueno, 🟡 regular, 🟡🔴 tirando
 * a malo, 🔴 malo. Admite medios puntos (4.5 → 🔴).
 */
export const riskDot = (risk: number) => (risk < 1.5 ? "🟢" : risk < 2.5 ? "🟢🟡" : risk < 3.5 ? "🟡" : risk < 4.5 ? "🟡🔴" : "🔴");

/** Nombre de canal de Koyrax: `🟢「DD-MM」name` (Discord pone en minúscula los canales de texto) (DD-MM del drop en UTC; sin fecha, solo el punto y el nombre). */
export function koyraxChannelName(name: string, risk: number, dropIso: string | null): string {
  const clean = name.normalize("NFKC").replace(/[#@:`<>]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
  const d = dropIso ? new Date(dropIso) : null;
  const dd = d && !Number.isNaN(d.getTime()) ? `「${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}」` : "";
  return `${riskDot(risk)}${dd}${(clean || "item").toLowerCase()}`;
}

/** Multiplicador «x1.5 - 3» (punto decimal, como Koyrax). */
export function multiplier(low: number, high?: number | null): string {
  const f = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));
  return high != null && high !== low ? `x${f(low)} - ${f(high)}` : `x${f(low)}`;
}

/** Tarjeta común: título con Koyrax11, «Exclusive Koyrax» con enlace al canal del drop y pie de marca. */
export function koyraxCard(name: string, lines: string[], opts: { channelId?: string | null; url?: string | null; thumbnail?: string | null } = {}): KoyraxEmbed {
  const description = [
    `${KOYRAX.exclusive} **Exclusive Koyrax** ${KOYRAX.exclusive}${opts.channelId ? `\n<#${opts.channelId}>` : ""}`,
    "",
    ...lines,
  ]
    .join("\n")
    .slice(0, 4000);
  return {
    title: `${KOYRAX.title} ${name} ${KOYRAX.title}`.slice(0, 256),
    description,
    color: KOYRAX.color,
    footer: { text: KOYRAX.footer },
    ...(opts.url ? { url: opts.url } : {}),
    ...(opts.thumbnail ? { thumbnail: { url: opts.thumbnail } } : {}),
  };
}

/** Región de una fecha: Europa (más UK/IE/TR) o el resto (EE. UU., Asia, Latinoamérica, Oceanía). */
export type Region = "eu" | "us";
export const EU_COUNTRIES = new Set("ES PT FR DE IT NL BE LU AT CH GB IE DK SE NO FI IS PL CZ SK HU RO BG GR HR SI RS TR EE LV LT MT CY UA BA ME MK AL".split(" "));
export const regionOf = (country: string): Region => (EU_COUNTRIES.has(country) ? "eu" : "us");
/** Lo mismo en SQL, para una columna de país. */
export const regionSql = (col: string) => `(CASE WHEN ${col} IN (${[...EU_COUNTRIES].map((c) => `'${c}'`).join(",")}) THEN 'eu' ELSE 'us' END)`;
