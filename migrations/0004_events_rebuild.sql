-- 0002/0003 were recorded as applied on the remote databases before the
-- table was actually rebuilt: they still had the older shipsite_events schema
-- with occurred_at NOT NULL and no default, so every insert failed
-- (NOT NULL constraint failed: shipsite_events.occurred_at) and no visit,
-- tool step or funnel event was ever stored. The tables hold no rows, so the
-- sink is rebuilt to the schema the Worker inserts into.
DROP TABLE IF EXISTS shipsite_events;
CREATE TABLE shipsite_events (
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
