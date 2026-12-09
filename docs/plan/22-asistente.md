# Koyrax — asistente de comunidad (diseño, 09-12-2026)

Estado: **alcance aprobado por el propietario (09-12-2026); fase 1 programada en la rama
`claude/koyrax-community-assistant`, sin desplegar.** Arranca en `off`; nada se lee hasta `/assistant shadow`.

Código: `packages/core/src/assistant.ts` (filtro, límites, verificación), `packages/core/src/gateway.ts`
(estados del Gateway), `apps/worker/src/assistant.ts` (D1, IA, envío), `apps/worker/src/gateway.ts`
(Durable Object `GatewayDO`), migración `0025_assistant.sql`, comando `/assistant` y botones `asst:*`.

## 1. Alcance: qué se lee y qué no

| Canal (id) | Fase | Se lee | El bot escribe |
|---|---|---|---|
| 「💬」GeneralCHAT (1394564498244894781) | 1 | sí: menciones al bot y respuestas a sus mensajes; fase 2 también preguntas claras sobre Koyrax | respuestas |
| 「📢」Announcement (1394214860098633819) | 1 | no (solo escribe) | cierre semanal @everyone (ya existe) y anuncios que apruebe el propietario |
| 「✏️」Suggestions (1412174258309693450) | 2 | menciones | agradecimiento / respuesta corta |
| 📢 privado del propietario (1393605492722368693) | 1 | botones y comandos del propietario | borradores, panel de estado |
| Tickets de Ticket Tool | 3 (solo diseño) | primer mensaje del ticket | **solo borrador** al canal privado; se envía tras visto bueno |
| MARKETPLACE (WTB/WTS), VIP, resto de canales | — | **nunca** | nunca |

- Fin único: contestar dudas sobre Koyrax (cómo funciona, horarios, dónde está la info de un
  artista/drop, roles) con los datos de D1.
- **No se guarda**: nombres de usuario, ids en claro ni historiales. Solo un contexto temporal
  (últimos 3 turnos del hilo, 300 caracteres cada uno, id de usuario con hash+sal) en D1, que
  **caduca a los 30 min** y que el cron borra. Contadores de límite por hora (sin texto).
- Logs (Worker y Actions): solo números (`assistant: 3 replies, 1 skipped`), nunca texto, autor ni token.
- Mensajes de bots y webhooks: se ignoran siempre.

## 2. Arquitectura

Leer en tiempo real exige el **Gateway** de Discord (WebSocket); el cron de 5 min no basta.

- **Durable Object `GatewayDO`** (clase SQLite, válida en el plan gratuito) dentro del Worker actual:
  abre un WebSocket saliente a `wss://gateway.discord.gg/?v=10&encoding=json`, IDENTIFY con
  intents `GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT`, heartbeat, RESUME y reconexión.
- El cron de 5 min hace de vigilante: si el DO no late (sin heartbeat > 2 min), lo despierta. Una
  alarma del DO cada minuto cubre los cortes entre crons.
- Filtro en el DO **antes** de cualquier otra cosa: guild = comunidad, canal en la lista de arriba,
  autor no bot, asistente `on`. Todo lo demás se descarta sin guardarlo.
- Respuesta: REST `POST /channels/{id}/messages` con `message_reference` (responde al mensaje),
  `allowed_mentions: {parse: []}` (nunca menciona a nadie salvo al autor; @everyone imposible desde aquí).
- Alternativa descartada como principal: sondear `GET /channels/{id}/messages` cada 5 min (sin DO).
  Más simple pero hasta 5 min de retraso; queda como **plan B** si el DO falla.
- Coste del DO: una conexión abierta 24 h ≈ 10.800 GB·s/día con 128 MB; el plan gratuito incluye
  13.000 GB·s/día → 0 €. Si se acercara al tope, se pasa al plan B.

## 3. Flujo de una mención

1. Gateway `MESSAGE_CREATE` → filtro (§2).
2. ¿Merece respuesta? Fase 1: menciona al bot o responde a un mensaje suyo. Fase 2: además,
   pregunta clara sobre Koyrax (clasificador barato por reglas: «?» + palabras como koyrax, role,
   when, drop, sign up, channel, nombre de artista/drop conocido en D1).
3. Límites: máx. **20 respuestas/hora** en total, **3 por usuario cada 10 min**, sin respuesta a
   un mismo usuario dos veces en 20 s. Si se pasa, no contesta (sin aviso).
4. Contexto real: busca en D1 los nombres citados (fichas `sheet`, artistas, drops) → hechos con
   fecha, ventas, canal (`<#id>`), registro. Más una FAQ fija en `packages/core` (cómo funciona,
   horarios: resumen 22:00, recordatorios 1 h y 10 min; roles y dónde pedirlos).
5. Redacción con IA (Groq → Gemini, ver §6) con instrucciones: inglés, tono cercano y breve
   (1-3 frases, como un miembro del staff), solo los hechos dados; si no hay dato, decirlo y
   señalar el canal; nada de precios ni fechas inventados, nada de promesas, sin enlaces externos
   que no vengan de D1.
6. Comprobación final en código: fechas y precios de la respuesta deben aparecer en los hechos;
   si no, se usa una respuesta de plantilla sin IA.
7. Envío. Se guarda el turno temporal (§1) y se suma al contador.

**Modo sombra** (primera semana): el bot no contesta en el chat; deja en 📢 privado «would reply:
…» con botones ✅ Send / ✏️ Skip, para ajustar el tono antes de soltarlo.

## 4. Borradores con aprobación (fase 3: tickets y promociones, solo diseño)

- Ticket nuevo (canal creado por Ticket Tool) → el bot lee el primer mensaje, prepara un borrador
  y lo publica en 📢 privado con botones **Send / Edit / Discard**. Solo con **Send** del propietario
  se envía al ticket. Nunca cierra tickets ni toca a Ticket Tool.
- Promociones: si un ticket o una mención pide promoción/partnership, el borrador propone el
  intercambio estándar (su anuncio en Koyrax ↔ el mensaje de Koyrax de Discohook en su canal),
  sin precios ni compromisos. Envío solo con visto bueno. Mismo flujo de botones.
- Los borradores caducan a las 48 h sin respuesta.

## 5. Pausa y control (solo propietario)

- Setting en D1 `assistant` = `off` (por defecto) | `shadow` | `on`.
- Comando `/assistant on|shadow|off|status` solo para el id del propietario (secret `OWNER_DISCORD_ID`).
- Variable `ASSISTANT_PAUSED=1` en Cloudflare = parada de emergencia sin desplegar.
- `DELIVERY_PAUSED=1` también lo para (igual que el resto de envíos).

## 6. IA y coste

- **Groq `llama-3.3-70b-versatile`** (ya usado): rápido (<1 s), plan gratuito ~1.000 peticiones/día.
  Con el tope de 20/h (máx. 480/día) entra de sobra → **0 €**.
- Respaldo **Gemini 2.5 Flash** (plan gratuito) y, si ambos fallan, respuesta de plantilla.
- Sin modelos de pago. El gasto total sigue dentro del máximo de 1 $/día (no añade nada).

## 7. Lo que necesita el propietario

1. **Message Content Intent**: https://discord.com/developers/applications → app Koyrax → **Bot** →
   *Privileged Gateway Intents* → activar **Message Content Intent** → *Save Changes*. (Server
   Members y Presence no hacen falta.)
2. Su **id de usuario de Discord** (Ajustes → Avanzado → Modo desarrollador; clic derecho en su
   nombre → Copiar ID) → guardarlo como secret `OWNER_DISCORD_ID` en GitHub.
3. El **mensaje de promoción de Discohook** (JSON de «Backup»/compartir) para la fase 3.
4. Confirmar el alcance de §1.

## 8. Fases

1. Menciones en GeneralCHAT: DO del Gateway, filtro, límites, FAQ + datos de D1, IA, `/assistant`,
   modo sombra → luego `on`.
2. Preguntas claras sin mención + Suggestions.
3. Tickets y promociones con borrador y aprobación (desactivado hasta que el propietario lo pida).
