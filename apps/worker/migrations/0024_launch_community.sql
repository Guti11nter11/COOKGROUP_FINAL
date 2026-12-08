-- Lanzamiento en el servidor de la comunidad Koyrax (08-12, visto bueno del propietario): los canales del
-- servidor de pruebas no se pasan. Se empieza de cero y el Worker crea solo los canales activos (artistas
-- con ventas por llegar y drops rentables por llegar); lo archivado en pruebas no se pasa.
DELETE FROM sheet;
DELETE FROM drop_item;
DELETE FROM setting WHERE key IN ('week_msgs', 'week_hash');
INSERT OR IGNORE INTO sheet_dirty (artist_id, since) SELECT DISTINCT artist_id, '2026-12-08T00:00:00Z' FROM show WHERE local_date >= '2026-12-08' AND is_package = 0;
