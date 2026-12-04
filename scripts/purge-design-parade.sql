-- Préparation locale uniquement : contrôler l’aperçu, puis remplacer ROLLBACK par
-- COMMIT seulement au moment de l’opération autorisée en production.
BEGIN;
CREATE TEMP TABLE purge_design_events ON COMMIT DROP AS
SELECT id, ip_hash FROM public.portfolio_visit_events
WHERE page_path ~ '^/design-parade-2027(\.html|/)?([?#]|$)'
   OR page_path ~ '^/(index\.html)?\?([^#]*&)?visite=design-parade(&|#|$)';
SELECT count(*) AS evenements_a_supprimer, count(DISTINCT ip_hash) AS visiteurs_concernes FROM purge_design_events;
DELETE FROM public.portfolio_visit_events e USING purge_design_events p WHERE e.id = p.id;
-- Recalculer uniquement les visiteurs touchés, sans effacer leurs autres visites.
UPDATE public.portfolio_visitors v SET
  visit_count = q.visit_count, first_seen = q.first_seen, last_seen = q.last_seen,
  last_page_path = q.page_path, last_page_title = q.page_title,
  last_referrer = q.referrer, location_label = q.location_label,
  city = q.city, region = q.region, country = q.country,
  device_type = q.device_type, browser = q.browser, user_agent = q.user_agent,
  language = q.language, timezone = q.timezone, screen_size = q.screen_size,
  ip_address = q.ip_address, ip_masked = q.ip_masked
FROM (
  SELECT DISTINCT ON (e.ip_hash) e.*,
    count(*) OVER (PARTITION BY e.ip_hash)::integer AS visit_count,
    min(e.visited_at) OVER (PARTITION BY e.ip_hash) AS first_seen,
    max(e.visited_at) OVER (PARTITION BY e.ip_hash) AS last_seen
  FROM public.portfolio_visit_events e
  WHERE e.event_type <> 'leave' AND e.ip_hash IN (SELECT ip_hash FROM purge_design_events)
  ORDER BY e.ip_hash, e.visited_at DESC, e.id DESC
) q WHERE v.ip_hash = q.ip_hash;
DELETE FROM public.portfolio_visitors v
WHERE v.ip_hash IN (SELECT ip_hash FROM purge_design_events)
  AND NOT EXISTS (SELECT 1 FROM public.portfolio_visit_events e WHERE e.ip_hash = v.ip_hash AND e.event_type <> 'leave');
ROLLBACK;
