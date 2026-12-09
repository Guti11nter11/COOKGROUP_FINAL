# Koyrax (antes GIRA) — radar de entradas, sneakers y collectibles

Proyecto personal del propietario (responder siempre en **español**; la salida pública de Koyrax va en
**inglés**). Bot de Discord **Koyrax** + Worker de Cloudflare + trabajos de GitHub Actions. Solo
**información** para comprar y revender: qué sale, cuándo, dónde registrarse, precio y reventa.
Detalle de decisiones, fuentes, formato y secretos: `docs/plan/21-referencia.md` (léelo cuando la
tarea toque fichas, fuentes, horarios o Discord). Plan Koyrax (tickets, sneakers, collectibles):
`docs/plan/20-koyrax.md`.

## Límites (no negociables)

- Solo información: cero compra automática, colas saltadas, pases `queueittoken`, proxies, cuentas
  compartidas o antibots esquivados (el canal FastPass de Koyrax no se replica).
- Repo **público**: claves solo en GitHub Secrets / Cloudflare; logs de Actions sin contenido del
  Discord privado, enlaces de alta ni tokens (lo sensible sale cifrado: `tools/discord/`).
- Webs sin API: solo páginas públicas, con moderación, User-Agent identificado y robots.txt; nunca
  búsquedas ni APIs internas. Reddit no se usa.
- Servidor de la comunidad Koyrax (en producción desde 08-12-2026, `DISCORD_GUILD_ID` 1389332718483144796): el
  bot solo publica en lo suyo (+ estado en 📢 y cierre semanal con @everyone en «📢 Announcement»).
  **Asistente** (cambio pedido por el propietario, 09-12-2026; detalle en `docs/plan/22-asistente.md`):
  solo con el interruptor `assistant` activado lee 「💬」GeneralCHAT (menciones y preguntas sobre Koyrax)
  y, en fases posteriores, 「✏️」Suggestions y tickets (estos solo con borrador aprobado por el propietario).
  Fin único: contestar dudas sobre Koyrax con datos de D1. No guarda nombres ni historiales (contexto
  temporal de 30 min); nada de texto ni autores en logs; nunca contesta a bots. El marketplace y el
  resto de chats no se leen ni se tocan. Allí el montaje nunca borra ni renombra
  (`planGuildLayout(..., destructive=false)`); el servidor de pruebas (1568641743853715516) queda para ensayos.

## Dónde está cada cosa

- `packages/core` (TS puro, Vitest): fichas (`sheet.ts`, regla única `actionableSales`), marca
  (`brand.ts`), Ticketmaster, DICE, Live Nation, correo.
- `apps/worker` (Cloudflare, D1, cron 5 min): ciclo, fichas en Discord, avisos, PWA, `/inbox`.
- `apps/jobs` (GitHub Actions, los lanza el Worker): noticias, registros, precios, DICE, blogs.
- Consultas a D1: un `.sql` de solo lectura en `apps/worker/maintenance/` (se ejecuta al hacer push;
  sin «;» en comentarios).

## Forma de trabajar

- Rama `claude/magical-franklin-u415fe`; publicar también en `claude/vigilant-euler-pkmop0`.
- Cada arreglo con su test (`npx vitest run packages/core apps/jobs`; Worker: `cd apps/worker &&
  npx vitest run`) y despliegue automático al hacer push.
- **Revisión de fichas**: `bash tools/review/run.sh` imprime solo `AUDITORÍA`/`HALLAZGO`. Con `OK`,
  una línea al propietario; con hallazgos, arreglar con test y desplegar. Leer el log completo solo
  para investigar un hallazgo.
- Ahorro de tokens: salidas de comandos cortas (`grep`, `head`), nada de volcar logs ni JSON enteros.
