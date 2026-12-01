/**
 * Auditoría automática de las fichas (lo que Claude revisaba a mano en cada revisión): así la revisión
 * programada solo lee un resumen de pocas líneas y gasta muchos menos tokens. Pura.
 */
const PROMO = /\b(offer|deal|black friday|cyber monday|2 ?for ?1|package|paquete|premium|platinum|day of show|hotel|parking|gift guide|meet ?(&|and) ?greet)\b/i;
const BAD_LINK = /queue-it|queueittoken|urldefense\.|eventtravel\./i;
const OUT_OF_ZONE = /\/[^)\s]*(asia|australia|oceania|japan|korea|apac)[^)\s]*\)/i;

export function auditSheets(sheets: { name: string; messages: string[] }[], now: Date): string[] {
  const out: string[] = [];
  const t = Math.floor(now.getTime() / 1000);
  for (const s of sheets) {
    const text = s.messages.join("\n");
    const past = [...text.matchAll(/<t:(\d+):F>/g)].filter((m) => Number(m[1]) < t).length;
    if (past) out.push(`${s.name}: ${past} hora(s) de venta ya pasadas`);
    for (const line of text.split("\n")) {
      if (/^## 🎟️ /.test(line) && PROMO.test(line)) out.push(`${s.name}: posible promoción → ${line.slice(7, 80)}`);
      if (BAD_LINK.test(line)) out.push(`${s.name}: enlace no permitido → ${line.slice(0, 80)}`);
      if (/^\*\*/.test(line) && OUT_OF_ZONE.test(line)) out.push(`${s.name}: registro de zona no cubierta → ${line.slice(0, 80)}`);
    }
    if (/^# .*(—\s*—|- -)/m.test(text)) out.push(`${s.name}: título con raya doble`);
    if (!/^# /m.test(text)) out.push(`${s.name}: ficha sin título`);
  }
  return out;
}
