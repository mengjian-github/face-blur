-- 0002 was applied on the remote databases with an earlier column set
-- (id, ip_hash, name, occurred_at, path, props, sid). Bring every environment
-- up to the sink's schema. SQLite cannot ALTER conditionally, so the table is
-- rebuilt: on the remote databases 0003 already added the columns and never
-- reruns; on a fresh environment the earlier table held no site events to
-- keep.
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
