-- Estado (30-11): salud del ciclo, fichas, registros y noticias de los últimos días (solo lectura, solo metadatos)
SELECT job, MAX(started_at) AS ultimo, SUM(ok = 0) AS fallos, COUNT(*) AS n FROM job_run WHERE started_at >= '2026-11-29T00:00:00Z' GROUP BY job;
SELECT h.status, COALESCE(f.tier, 1) AS tier, COUNT(*) AS n FROM sheet h LEFT JOIN follow f ON f.artist_id = h.artist_id GROUP BY 1, 2;
SELECT COUNT(*) AS pendientes FROM sheet_dirty;
SELECT COUNT(*) AS shows_nuevos_3d FROM show WHERE first_seen_at >= '2026-11-27T00:00:00Z';
SELECT COUNT(*) AS fechas_dice FROM show WHERE source_id LIKE 'dice:%';
SELECT a.name, s.label, substr(s.url, 1, 70) AS url, substr(s.found_at, 6, 11) AS cuando FROM artist_signup s JOIN artist a ON a.id = s.artist_id WHERE s.found_at >= '2026-11-27T00:00:00Z' AND s.url NOT LIKE '%bandsintown%' ORDER BY s.found_at DESC LIMIT 25;
SELECT a.name, m.label, substr(m.url, 1, 70) AS url, m.source FROM artist_signup_manual m JOIN artist a ON a.id = m.artist_id WHERE m.added_at >= '2026-11-25T00:00:00Z';
SELECT n.artist_name, n.category, (SELECT tier FROM follow WHERE artist_id = n.artist_id) AS tier, substr(n.created_at, 6, 11) AS cuando FROM news n WHERE n.created_at >= '2026-11-30T00:00:00Z' AND n.category IN ('tour_announced', 'presale', 'on_sale', 'signup', 'extra_date') ORDER BY n.created_at DESC LIMIT 25;
SELECT COUNT(*) AS accesos_gmail FROM presale_access;
SELECT COUNT(*) AS ascendidos FROM follow WHERE tier = 2;
