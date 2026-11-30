-- Koyrax (30-11): republicar las fichas activas con la nueva marca
INSERT OR IGNORE INTO sheet_dirty (artist_id, since) SELECT artist_id, '2026-11-30T15:00:00Z' FROM sheet WHERE status = 'active';
