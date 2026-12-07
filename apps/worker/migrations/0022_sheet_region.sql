-- Una ficha por artista y región (decisión del propietario, 07-12): Europa ('eu') en 🎟️ TICKETS EU y
-- EE. UU./Asia/resto ('us') en 🎫 TICKETS US - ASIA. Las fichas existentes quedan como 'eu' y el Worker
-- las reparte en la siguiente pasada.
CREATE TABLE sheet_new (
  artist_id TEXT NOT NULL REFERENCES artist(id),
  region TEXT NOT NULL DEFAULT 'eu' CHECK (region IN ('eu', 'us')),
  channel_id TEXT NOT NULL,
  message_ids TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  updated_at TEXT NOT NULL,
  tracked_sale INTEGER NOT NULL DEFAULT 0,
  rendered_json TEXT,
  card_json TEXT,
  PRIMARY KEY (artist_id, region)
);
INSERT INTO sheet_new (artist_id, region, channel_id, message_ids, content_hash, status, updated_at, tracked_sale, rendered_json, card_json)
  SELECT artist_id, 'eu', channel_id, message_ids, content_hash, status, updated_at, tracked_sale, rendered_json, card_json FROM sheet;
DROP TABLE sheet;
ALTER TABLE sheet_new RENAME TO sheet;
