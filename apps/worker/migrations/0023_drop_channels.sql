-- Un canal por drop (como en tickets): «🟢「12-12」nombre» en 👟 SNEAKERS / 🎮 COLLECTIBLES, con su tarjeta;
-- pasado el drop, a 📁 ARCHIVED SNEAKERS / 📁 ARCHIVED COLLECTIBLES.
ALTER TABLE drop_item ADD COLUMN item_channel_id TEXT;
ALTER TABLE drop_item ADD COLUMN item_message_id TEXT;
ALTER TABLE drop_item ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
