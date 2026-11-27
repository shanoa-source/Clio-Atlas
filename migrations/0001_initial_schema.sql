-- Clio Atlas — Cloudflare D1 (Edge SQLite) Initial Schema & Composite Spatio-Temporal Indexes
-- Apply locally:  npx wrangler d1 migrations apply clio-atlas-db --local
-- Apply remotely: npx wrangler d1 migrations apply clio-atlas-db --remote

CREATE TABLE IF NOT EXISTS polities (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  polity_group_id TEXT,
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_polities_time ON polities (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_polities_bbox ON polities (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_polities_source_time ON polities (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS territories (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  polity_id TEXT NOT NULL,
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL,
  max_lon REAL,
  min_lat REAL,
  max_lat REAL,
  tier TEXT NOT NULL,
  sovereignty_priority INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_territories_time ON territories (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_territories_bbox ON territories (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_territories_polity ON territories (polity_id);
CREATE INDEX IF NOT EXISTS idx_territories_source_time ON territories (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS population_nodes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_population_nodes_time ON population_nodes (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_population_nodes_bbox ON population_nodes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_population_nodes_source_time ON population_nodes (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS night_light_nodes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_night_light_nodes_time ON night_light_nodes (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_night_light_nodes_bbox ON night_light_nodes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_night_light_nodes_source_time ON night_light_nodes (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS transport_routes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transport_routes_time ON transport_routes (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_transport_routes_bbox ON transport_routes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_transport_routes_source_time ON transport_routes (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS species_discoveries (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_species_discoveries_time ON species_discoveries (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_species_discoveries_bbox ON species_discoveries (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_species_discoveries_source_time ON species_discoveries (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS mortality_catastrophes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  min_lon REAL NOT NULL,
  max_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_time ON mortality_catastrophes (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_bbox ON mortality_catastrophes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_source_time ON mortality_catastrophes (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS space_missions (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER NOT NULL,
  valid_to INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_space_missions_time ON space_missions (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_space_missions_source_time ON space_missions (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS custom_events (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER,
  valid_to INTEGER,
  min_lon REAL,
  max_lon REAL,
  min_lat REAL,
  max_lat REAL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_events_time ON custom_events (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_custom_events_bbox ON custom_events (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX IF NOT EXISTS idx_custom_events_source_time ON custom_events (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'runtime',
  valid_from INTEGER,
  valid_to INTEGER,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_books_time ON books (valid_from, valid_to);
CREATE INDEX IF NOT EXISTS idx_books_source_time ON books (source, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS prompts (
  lang TEXT PRIMARY KEY,
  prompt_text TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS atlas_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
