-- Asistente de comunidad (docs/plan/22-asistente.md). Nada de nombres: el usuario va con hash (HMAC).
-- Contexto temporal: caduca a los 30 min y el cron lo borra.
CREATE TABLE assistant_turn (
  channel_id TEXT NOT NULL,
  user_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX assistant_turn_at ON assistant_turn (channel_id, user_hash, at);
-- Respuestas dadas (solo instante y hash) para los límites por hora.
CREATE TABLE assistant_reply (
  at INTEGER NOT NULL,
  user_hash TEXT NOT NULL
);
CREATE INDEX assistant_reply_at ON assistant_reply (at);
-- Borradores del modo sombra (texto del bot, no del usuario). Caducan a las 48 h.
CREATE TABLE assistant_draft (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_hash TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
