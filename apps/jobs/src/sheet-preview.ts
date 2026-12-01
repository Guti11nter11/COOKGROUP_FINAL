import { gira } from "./gira-client";
import { auditSheets } from "./audit-lib";

/** Fuerza una pasada de publicación (resultado y errores de Discord, sin contenido privado). */
console.log(`Publicación: ${JSON.stringify(await gira("/enrich/publish", {}))}`);

/** Imprime el texto de las fichas activas (datos públicos) para revisar formato y contenido. */
const sheets = await gira<{ name: string; messages: string[] }[]>("/enrich/preview");
for (const s of sheets) console.log(`\n########## ${s.name}\n${s.messages.join("\n\n—— (mensaje siguiente) ——\n\n")}`);

/** Resumen corto al final: lo único que tiene que leer la revisión programada. */
const findings = auditSheets(sheets, new Date());
console.log(`\nAUDITORÍA: ${findings.length ? `${findings.length} hallazgos` : "OK"} · ${sheets.length} fichas activas`);
for (const f of findings) console.log(`HALLAZGO: ${f}`);
