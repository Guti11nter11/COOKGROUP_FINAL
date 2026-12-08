/**
 * Ensayo del montaje en el servidor de la comunidad (sin cambios): qué crearía, qué nombres nuestros ya
 * existen allí y quién puede ver sus categorías equivalentes. Solo imprime nuestros nombres y nombres de
 * roles; nada de mensajes ni de canales ajenos.
 */
import { LAYOUT, planGuildLayout, type ExistingChannel } from "@gira/core";
import { discord } from "./discord-api";

const token = process.env.DISCORD_BOT_TOKEN!;
const guild = process.env.PLAN_GUILD_ID ?? "1389332718483144796";
const existing = await discord<(ExistingChannel & { permission_overwrites?: { id: string; type: number; allow: string; deny: string }[] })[]>(token, "GET", `/guilds/${guild}/channels`);
const roles = await discord<{ id: string; name: string; permissions: string }[]>(token, "GET", `/guilds/${guild}/roles`);
const roleName = (id: string) => (id === guild ? "@everyone" : roles.find((r) => r.id === id)?.name ?? "(usuario)");
const VIEW = 1n << 10n;
const everyone = roles.find((r) => r.id === guild)!;
console.log(`Canales: ${existing.length} / 500 · @everyone ve por defecto: ${(BigInt(everyone.permissions) & VIEW) !== 0n}`);
const ours = new Set(LAYOUT.flatMap((c) => [c.name, ...c.channels.map((ch) => ch.name)]).concat(["🎫 TICKETS US - ASIA", "📁 ARCHIVED SNEAKERS", "📁 ARCHIVED COLLECTIBLES"]));
for (const c of existing.filter((x) => ours.has(x.name))) {
  const ow = (c.permission_overwrites ?? [])
    .map((o) => `${roleName(o.id)}${(BigInt(o.allow) & VIEW) !== 0n ? " ve" : (BigInt(o.deny) & VIEW) !== 0n ? " NO ve" : ""}`)
    .join(", ");
  console.log(`YA EXISTE: ${c.name} (${c.type === 4 ? "categoría" : "canal"}) · ${ow || "sin permisos propios"}`);
}
for (const op of planGuildLayout(existing, true, false)) console.log(`CREARÍA: ${op.op === "create_category" ? `categoría ${op.name}` : op.op === "create_channel" ? `#${op.name} en ${op.parent}${op.private ? " (privado)" : ""}` : op.op}`);
// Canales de la categoría GENERAL CHAT y sin categoría (solo nombres): dónde va el anuncio semanal.
const general = existing.find((c) => c.type === 4 && /general chat/i.test(c.name));
for (const c of existing.filter((x) => x.type !== 4 && (x.parent_id === (general?.id ?? "-") || !x.parent_id))) console.log(`GENERAL: ${c.name} · id ${c.id} · tipo ${c.type}`);
for (const c of existing.filter((x) => x.type !== 4 && /announc|anunc|news|noticias|info|update/i.test(x.name.normalize("NFKC")))) {
  const cat = existing.find((x) => x.id === c.parent_id)?.name ?? "-";
  console.log(`ANUNCIOS: ${c.name.normalize("NFKC")} · id ${c.id} · tipo ${c.type} · en ${cat.normalize("NFKC")}`);
}
