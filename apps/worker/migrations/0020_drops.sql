-- Drops de sneakers y collectibles (Koyrax): una tarjeta por drop en #releases-sneakers o
-- #releases-collectibles, editada en su sitio cuando cambian sus datos.
CREATE TABLE IF NOT EXISTS drop_item (
  id TEXT PRIMARY KEY,
  vertical TEXT NOT NULL,
  json TEXT NOT NULL,
  hash TEXT NOT NULL,
  channel_id TEXT,
  message_id TEXT,
  drop_date TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS drop_item_vertical ON drop_item (vertical, drop_date);
