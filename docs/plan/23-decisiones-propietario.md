# Koyrax — decisiones del propietario (conversación «KOYRAX», 01-12 → 15-12-2026)

Memoria de todo lo que el propietario pidió o decidió, para que cualquier sesión nueva trabaje igual. Si algo
del código contradice esto, manda lo más reciente.

## Objetivo y tono
- Discord automático para la comunidad Koyrax (~1.060 miembros; antes ~1.500). Quiere hacer crecer la comunidad.
- Salida pública en inglés; con el propietario, en español. Mayúscula al empezar cada valor ("Medium", "Not Confirmed Yet").
- Nada de ruido: no repetir la misma información en varios canales; menciones sin abusar.

## Servidores
- Comunidad 1389332718483144796 (producción desde 08-12). Pruebas 1568641743853715516 (ensayos).
- El bot es Administrador en la comunidad y puede mencionar @everyone y todos los roles.
- Archivados antiguos de la comunidad borrados (297 canales, 08-12). Canales hechos a mano de artistas y
  zapatillas pasados a 📁 ARCHIVED TICKETS / 📁 ARCHIVED SNEAKERS (09-12). Al lanzar, solo se pasó lo activo.
- Canales que NO quiere: general, welcome y status públicos, news, rumors, presales, upcoming-tickets,
  releases-tickets, releases-sneakers, releases-collectibles, nfl, f1. Sí quiere: football, tennis, other-sports.
- Nada de mensajes sobre la app del iPhone ni Safari.

## Menciones
- Roles: Tickets EU / Tickets USA / Tickets ASIA / Tickets Football, Sneakers, Lucky Collectibles (Groupbuy,
  F&F y Koyrax Member no se mencionan).
- Daily Release: mencionar los roles de tickets de las regiones que venden mañana.
- Extra dates: mención al rol solo si es 🟢 y ⭐⭐⭐.
- Drops: la mención va en el canal propio del drop (no hay canal de releases).
- @everyone: solo anuncios generales («📢 Announcement»). Cierre semanal los domingos a las 20:00 («gracias a
  todos, seguimos con el proyecto Koyrax…»).
- Cada vertical por separado: nunca un mismo mensaje con tickets y sneakers mencionando a los dos roles.

## Estado y canales privados
- Estado de Koyrax en el canal privado 📢 (1393605492722368693) de la comunidad, con mucha información.
- 🔐-sign-ups (categoría 🔒 OWNER, solo el propietario): registros que hacer, solo de artistas 🟢.

## Calendario
- Daily Release a las 22:01: SOLO el día siguiente (el martes sale el miércoles), una línea por artista
  «`09:00/10:30` #canal», sin pie «Madrid time · info only…». Sin nada: mensaje de día de descanso.
- Debajo del daily, las tarjetas de Koyrax de los artistas que venden mañana.
- Weekly: domingos a las 19:00, un mensaje nuevo con los 7 días siguientes, mismo formato. Le gusta así.
- Reminders: le gustan como están.

## Fichas de tickets (canal por artista)
- La tarjeta de Koyrax NO va en el canal del artista (va en el daily). El canal empieza por la ficha.
- Una ficha por región: Europa en 🎟️ TICKETS EU; EE. UU., Asia y el resto en 🎫 TICKETS US - ASIA.
- Título: con estrellas, sin los emojis/campanas de Koyrax ("# Bon Jovi — Forever Tour ⭐⭐").
- Cabecera con TODAS las categorías aunque falten («Not Confirmed Yet», investigando antes): General Sale,
  Ticket Limit, Risk (color), Difficulty To Get Tickets, Prices, Capacity, Estimated Resale, Resale (Viagogo ·
  StubHub · Vivid Seats, sin «to compare»), Official Links.
- Colores: 🟢 muy bueno, 🟢🟡 bueno, 🟡 regular, 🟡🔴 tirando a malo, 🔴 malo (sin naranja).
- Reventa estimada más diferenciada entre artistas: Latinoamérica baja (salvo megaestrellas como Bad Bunny);
  recintos pequeños para el artista suben (p. ej. Bon Jovi con 10.000 en Atlanta). Para él, Lucho RK es 🔴.
- Sign up: enlaces de App Store / Google Play en las preventas por app (SiriusXM…); fan clubs con precio y
  funcionamiento investigados (data/fanclubs.json; U2: Feedback vs Hype); sin la línea combinada «Live Nation &
  SiriusXM» si cada una tiene la suya.
- En cada venta, solo la hora y las fechas: fuera «Unique link by email…» y «Event page + code…».
- Pie: «Updated hace X · Koyrax» (sin «info only, you buy»).
- Extra dates: solo cuando ya salieron a la venta otras fechas de esa gira.

## Sneakers
- Solo zapatillas (nada de ropa, figuras ni juguetes: BAPE «Baby Milo» fuera).
- Rentables: colaboraciones (Off-White 2, Travis 1.5, BAPE 4.5 = no) y modelos muy demandados sin colaboración
  (Kobe Protro, AJ11, AJ4, AJ1 High OG), confirmados con reventa cuando haya datos.
- No basta con avisar: tiendas y horas de cada drop («Drop Times & Links»), como en tickets.
- Un canal individual por drop «🟢「DD-MM」nombre», como en tickets.
- APIFY_TOKEN ya añadido: StockX conectado (15-12) con el actor público rl1987/stockx-api-scraper, por SKU, una vez
  al día (pasada de las 09:20, máx. 12 sneakers, tope de 1 $/día). Reventa = tramo central de tallas; Best Sizes =
  3 tallas más caras que pagan ×1,3. Si no paga, se retira y queda descartado (archived = 2). GOAT, pendiente.

## Collectibles
- Pokémon TCG sellado, Pop Mart (Labubu), KAWS, Hot Wheels RLC, Funko: qué sale, en qué tienda, si hay que
  registrarse o pagar membership, precios y reventa. Próxima colección: Flowing Fists, 06-02-2027.

## Coste en tokens de Claude
- El bot no usa Claude (Groq/Gemini). El gasto viene de las sesiones: conversaciones nuevas y cortas.
  Revisión programada una vez al día (09:47).

## Futuro (sesión «Koyrax: asistente de comunidad», rama claude/koyrax-community-assistant)
- Contestar como el propietario en el chat general y en anuncios, y más adelante tickets y promociones (otros
  se promocionan en Koyrax a cambio de publicar Koyrax en su canal). Hay un mensaje de promoción en Discohook.
