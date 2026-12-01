import { describe, expect, it } from "vitest";
import { auditSheets } from "../src/audit-lib";

const NOW = new Date("2026-12-01T10:00:00Z");
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe("auditoría automática de fichas", () => {
  it("una ficha correcta no da hallazgos", () => {
    expect(auditSheets([{ name: "U2", messages: [`# U2 ⭐⭐⭐`, `## 🎟️ Artist Presale\n🕙 <t:${at("2026-12-03T15:00:00Z")}:F>`] }], NOW)).toEqual([]);
  });
  it("detecta horas pasadas, promociones, enlaces de cola, registros de Asia y títulos con raya doble", () => {
    const got = auditSheets(
      [{ name: "X", messages: [`# X — — Tour`, `## 🎟️ Black Friday Deal\n🕙 <t:${at("2026-11-30T10:00:00Z")}:F>`, `🇬🇧 [London](https://queue-it.net/x)`, `**Artist Presale** → [Cobrand](https://drop.cobrand.com/d/X/TRAsia)`] }],
      NOW,
    );
    expect(got).toHaveLength(5);
  });
});
