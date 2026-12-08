import { planGuildLayout, TEST_GUILD, type ExistingChannel } from "@gira/core";
import { discord } from "./discord-api";

const token = process.env.DISCORD_BOT_TOKEN;
const guild = process.env.DISCORD_GUILD_ID ?? "1568641743853715516";
if (!token) throw new Error("Falta DISCORD_BOT_TOKEN");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const info = await discord<{ features: string[] }>(token, "GET", `/guilds/${guild}`);
const hasCommunity = info.features.includes("COMMUNITY");
const existing = await discord<ExistingChannel[]>(token, "GET", `/guilds/${guild}/channels`);
// Solo en el servidor de pruebas se renombra o borra; en el de la comunidad, únicamente se crea.
const ops = planGuildLayout(existing, hasCommunity, guild === TEST_GUILD);
console.log(`Comunidad: ${hasCommunity ? "sí" : "no"} · canales actuales: ${existing.length} · cambios: ${ops.length}`);

const categoryIds = new Map(existing.filter((c) => c.type === 4).map((c) => [c.name, c.id]));
let position = existing.length;
for (const op of ops) {
  if (op.op === "rename") {
    const before = existing.find((c) => c.id === op.id);
    await discord(token, "PATCH", `/channels/${op.id}`, { name: op.name, ...(op.topic ? { topic: op.topic } : {}) });
    if (before?.type === 4) categoryIds.set(op.name, op.id);
    console.log(`~ ${before?.name ?? op.id} → ${op.name}`);
  } else if (op.op === "delete") {
    await discord(token, "DELETE", `/channels/${op.id}`);
    console.log(`- ${op.name}`);
  } else if (op.op === "create_category") {
    // Fuera del servidor de pruebas, la categoría nueva copia quién ve 🎟️ TICKETS EU (solo miembros), salvo la privada.
    const model = guild === TEST_GUILD || op.name === "🔒 OWNER" ? undefined : (existing as (ExistingChannel & { permission_overwrites?: unknown[] })[]).find((c) => c.type === 4 && c.name === "🎟️ TICKETS EU")?.permission_overwrites;
    const c = await discord<{ id: string }>(token, "POST", `/guilds/${guild}/channels`, { name: op.name, type: 4, position: position++, ...(model ? { permission_overwrites: model } : {}) });
    categoryIds.set(op.name, c.id);
    console.log(`+ categoría ${op.name}`);
  } else {
    const parent_id = categoryIds.get(op.parent);
    // Canal privado: nadie lo ve salvo el propietario (y el bot, que es administrador).
    const permission_overwrites = op.private ? [{ id: guild, type: 0, deny: String(1 << 10) }] : undefined;
    await discord(token, "POST", `/guilds/${guild}/channels`, { name: op.name, type: op.type, parent_id, topic: op.topic, permission_overwrites });
    console.log(`+ #${op.name} (${op.parent})`);
  }
  await sleep(1000);
}
console.log(ops.length ? "Listo." : "0 cambios: el servidor ya tiene la estructura completa.");

// Roles de Koyrax (los mismos que en el servidor de la comunidad) para que las menciones se vean igual.
const KOYRAX_ROLES = ["「🎟️」Tickets EU", "「🎫」Tickets USA", "「🎫」Tickets ASIA", "「⚽」Tickets Football", "「👟」Sneakers", "「🎮」Lucky Collectibles"];
const norm = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
const roles = await discord<{ name: string }[]>(token, "GET", `/guilds/${guild}/roles`);
for (const name of KOYRAX_ROLES) {
  if (roles.some((r) => norm(r.name) === norm(name))) continue;
  await discord(token, "POST", `/guilds/${guild}/roles`, { name, mentionable: false });
  console.log(`+ rol ${name}`);
  await sleep(1000);
}

// Comandos (/proximas, /gira, /seguir, /dejar): registro idempotente en el servidor.
const appId = process.env.DISCORD_APPLICATION_ID;
if (appId) {
  const { DISCORD_COMMANDS } = await import("@gira/core");
  await discord(token, "PUT", `/applications/${appId}/guilds/${guild}/commands`, DISCORD_COMMANDS);
  console.log(`Comandos registrados: ${DISCORD_COMMANDS.map((c) => `/${c.name}`).join(" ")}`);
} else {
  console.log("Sin DISCORD_APPLICATION_ID: no se registran comandos");
}
