-- Site event sink: validated POST /api/_site/events payloads persist here
-- before the route acknowledges. Probe, entrance and site_version_id are
-- kept so Shipsite's copy counts only real visits.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  site_version_id TEXT,
  probe INTEGER NOT NULL DEFAULT 0,
  entrance INTEGER NOT NULL DEFAULT 0,
  sid TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name_time ON shipsite_events (name, created_at);
