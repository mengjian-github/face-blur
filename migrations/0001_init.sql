-- Face Blur: sessions, OAuth state, orders, contact messages.
CREATE TABLE IF NOT EXISTS shipsite_auth_sessions (
  id TEXT PRIMARY KEY,
  user_key TEXT NOT NULL,
  email TEXT NOT NULL,
  google_sub TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON shipsite_auth_sessions (user_key);

CREATE TABLE IF NOT EXISTS shipsite_oauth_states (
  state TEXT PRIMARY KEY,
  redirect_to TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shipsite_orders (
  id TEXT PRIMARY KEY,
  user_key TEXT,
  email TEXT,
  tier TEXT NOT NULL,
  period TEXT,
  mode TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_order_id TEXT UNIQUE,
  amount_usd REAL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON shipsite_orders (user_key);

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  path TEXT,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);
