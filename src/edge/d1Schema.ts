import {
  CustomHistoricalEvent,
  GeoBBox,
  ImportedMortalityCatastropheRecord,
  ImportedNightLightNodeRecord,
  ImportedPolityRecord,
  ImportedPopulationNodeRecord,
  ImportedTransportRouteRecord,
} from '../types/history';

/**
 * Pure SQLite DDL statements matching `migrations/0001_initial_schema.sql` 1-for-1.
 * Kept runtime-agnostic (zero `node:fs` imports) so Cloudflare Workers isolates and local
 * SQLite test harnesses can idempotently bootstrap schema on fresh D1 instances.
 */
export const D1_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS polities (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_polities_time ON polities (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_polities_bbox ON polities (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_polities_source_time ON polities (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS territories (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_territories_time ON territories (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_territories_bbox ON territories (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_territories_polity ON territories (polity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_territories_source_time ON territories (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS population_nodes (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_population_nodes_time ON population_nodes (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_population_nodes_bbox ON population_nodes (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_population_nodes_source_time ON population_nodes (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS night_light_nodes (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_night_light_nodes_time ON night_light_nodes (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_night_light_nodes_bbox ON night_light_nodes (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_night_light_nodes_source_time ON night_light_nodes (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS transport_routes (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transport_routes_time ON transport_routes (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_transport_routes_bbox ON transport_routes (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_transport_routes_source_time ON transport_routes (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS species_discoveries (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_species_discoveries_time ON species_discoveries (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_species_discoveries_bbox ON species_discoveries (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_species_discoveries_source_time ON species_discoveries (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS mortality_catastrophes (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_time ON mortality_catastrophes (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_bbox ON mortality_catastrophes (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_mortality_catastrophes_source_time ON mortality_catastrophes (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS space_missions (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'runtime',
    valid_from INTEGER NOT NULL,
    valid_to INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_space_missions_time ON space_missions (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_space_missions_source_time ON space_missions (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS custom_events (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_custom_events_time ON custom_events (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_custom_events_bbox ON custom_events (min_lon, max_lon, min_lat, max_lat)`,
  `CREATE INDEX IF NOT EXISTS idx_custom_events_source_time ON custom_events (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'runtime',
    valid_from INTEGER,
    valid_to INTEGER,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_books_time ON books (valid_from, valid_to)`,
  `CREATE INDEX IF NOT EXISTS idx_books_source_time ON books (source, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS prompts (
    lang TEXT PRIMARY KEY,
    prompt_text TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS atlas_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export function computePolityBBox(p: ImportedPolityRecord): GeoBBox {
  let minLon = p.capitalCoords[0];
  let maxLon = p.capitalCoords[0];
  let minLat = p.capitalCoords[1];
  let maxLat = p.capitalCoords[1];

  const expandZone = (coords: [number, number], radiusLon: number, radiusLat: number) => {
    const lonDeg = Number.isFinite(radiusLon) ? Math.abs(radiusLon) : 0;
    const latDeg = Number.isFinite(radiusLat) ? Math.abs(radiusLat) : 0;
    if (coords[0] - lonDeg < minLon) minLon = coords[0] - lonDeg;
    if (coords[0] + lonDeg > maxLon) maxLon = coords[0] + lonDeg;
    if (coords[1] - latDeg < minLat) minLat = coords[1] - latDeg;
    if (coords[1] + latDeg > maxLat) maxLat = coords[1] + latDeg;
  };

  for (const z of p.coreZones ?? []) {
    expandZone(z.coords, z.radiusLon, z.radiusLat);
  }
  for (const z of p.influenceZones ?? []) {
    expandZone(z.coords, z.radiusLon, z.radiusLat);
  }

  return {
    minLon: +Math.max(-180, minLon).toFixed(5),
    maxLon: +Math.min(180, maxLon).toFixed(5),
    minLat: +Math.max(-90, minLat).toFixed(5),
    maxLat: +Math.min(90, maxLat).toFixed(5),
  };
}

export function computeRouteBBox(r: ImportedTransportRouteRecord): GeoBBox {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of r.waypoints) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (!Number.isFinite(minLon)) {
    return { minLon: 0, maxLon: 0, minLat: 0, maxLat: 0 };
  }
  return {
    minLon: +minLon.toFixed(5),
    maxLon: +maxLon.toFixed(5),
    minLat: +minLat.toFixed(5),
    maxLat: +maxLat.toFixed(5),
  };
}

export function computePopulationNodeBBox(n: ImportedPopulationNodeRecord): GeoBBox {
  const [lon, lat] = n.center;
  const rLon = Number.isFinite(n.radiusDegLon) ? Math.abs(n.radiusDegLon) : 0;
  const rLat = Number.isFinite(n.radiusDegLat) ? Math.abs(n.radiusDegLat) : 0;
  let minLon = lon - rLon;
  let maxLon = lon + rLon;
  let minLat = lat - rLat;
  let maxLat = lat + rLat;

  for (const sub of n.thermalSubZones ?? []) {
    const slon = sub.coords[0];
    const slat = sub.coords[1];
    const srLon = Math.abs(sub.radiusLon || 0);
    const srLat = Math.abs(sub.radiusLat || 0);
    if (slon - srLon < minLon) minLon = slon - srLon;
    if (slon + srLon > maxLon) maxLon = slon + srLon;
    if (slat - srLat < minLat) minLat = slat - srLat;
    if (slat + srLat > maxLat) maxLat = slat + srLat;
  }

  return {
    minLon: +Math.max(-180, minLon).toFixed(5),
    maxLon: +Math.min(180, maxLon).toFixed(5),
    minLat: +Math.max(-90, minLat).toFixed(5),
    maxLat: +Math.min(90, maxLat).toFixed(5),
  };
}

export function computeNightLightNodeBBox(nl: ImportedNightLightNodeRecord): GeoBBox {
  const [lon, lat] = nl.coords;
  const spread = Number.isFinite(nl.spreadDeg) ? Math.abs(nl.spreadDeg) : 0;
  return {
    minLon: +Math.max(-180, lon - spread).toFixed(5),
    maxLon: +Math.min(180, lon + spread).toFixed(5),
    minLat: +Math.max(-90, lat - spread).toFixed(5),
    maxLat: +Math.min(90, lat + spread).toFixed(5),
  };
}

export function computeMortalityCatastropheBBox(c: ImportedMortalityCatastropheRecord): GeoBBox {
  const [lon, lat] = c.coords;
  const spread = Number.isFinite(c.spreadDeg) ? Math.abs(c.spreadDeg) : 0;
  let minLon = lon - spread;
  let maxLon = lon + spread;
  let minLat = lat - spread;
  let maxLat = lat + spread;

  for (const sub of c.thermalSubZones ?? []) {
    const slon = sub.coords[0];
    const slat = sub.coords[1];
    const srLon = Math.abs(sub.radiusLon || 0);
    const srLat = Math.abs(sub.radiusLat || 0);
    if (slon - srLon < minLon) minLon = slon - srLon;
    if (slon + srLon > maxLon) maxLon = slon + srLon;
    if (slat - srLat < minLat) minLat = slat - srLat;
    if (slat + srLat > maxLat) maxLat = slat + srLat;
  }

  return {
    minLon: +Math.max(-180, minLon).toFixed(5),
    maxLon: +Math.min(180, maxLon).toFixed(5),
    minLat: +Math.max(-90, minLat).toFixed(5),
    maxLat: +Math.min(90, maxLat).toFixed(5),
  };
}

export function computeCustomEventBBox(ev: CustomHistoricalEvent): GeoBBox | null {
  if (ev.bbox) {
    return {
      minLon: Math.min(ev.bbox.minLon, ev.bbox.maxLon),
      maxLon: Math.max(ev.bbox.minLon, ev.bbox.maxLon),
      minLat: Math.min(ev.bbox.minLat, ev.bbox.maxLat),
      maxLat: Math.max(ev.bbox.minLat, ev.bbox.maxLat),
    };
  }
  if (Array.isArray(ev.coords) && ev.coords.length === 2) {
    return {
      minLon: ev.coords[0],
      maxLon: ev.coords[0],
      minLat: ev.coords[1],
      maxLat: ev.coords[1],
    };
  }
  return null;
}
