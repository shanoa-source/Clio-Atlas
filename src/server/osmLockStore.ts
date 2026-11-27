import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { resolveOsmBoundariesOnEdge } from '../edge/osmEdgeService';
import { GeoBBox, GeoJsonMultiPolygon } from '../types/history';

export const OSM_LOCK_RELATIVE_PATH = path.join('data', 'cache', 'osm_lock.json');
export const LOCAL_OSM_ARCHIVE_RELATIVE_PATH = path.join(
  '.cache',
  'osm-geometries',
  'osm_geometries_v1.json.gz',
);
export const DEFAULT_OSM_ARCHIVE_FILE = 'osm_geometries_v1.json.gz';
export const DEFAULT_OSM_ARCHIVE_BASE_URL = 'https://tiles.clioatlas.org/osm-archive';

const LEGACY_TMP_CACHE_FILE = path.join(
  os.tmpdir(),
  'civilization-atlas-osm-cache',
  'osm-boundaries-v1.json',
);

export interface OsmLockEntry {
  osmId: string;
  bbox: GeoBBox;
  adminLevel?: number;
  name?: string;
  sha256: string;
  polygonCount: number;
  vertexCount: number;
  archiveFile: string;
  lockedAt: string;
  source: 'nominatim' | 'r2-archive' | 'local-archive' | 'legacy-tmp-migration' | 'seed';
}

export interface OsmLockFile {
  schemaVersion: '1.0.0';
  updatedAt: string;
  archiveBaseUrl: string;
  entries: Record<string, OsmLockEntry>;
}

export interface OsmDriftDiagnostic {
  osmId: string;
  expectedSha256: string;
  actualSha256: string;
  bboxShiftDeg: number;
  areaRatioDelta: number;
  severeDrift: boolean;
}

export interface LoadLockedOsmResult {
  geometries: Record<string, GeoJsonMultiPolygon>;
  lockFile: OsmLockFile;
  stats: {
    requestedCount: number;
    fromLocalArchive: number;
    fromLegacyTmp: number;
    fromR2Archive: number;
    fromUpstreamNominatim: number;
    missingIds: string[];
    driftWarnings: OsmDriftDiagnostic[];
  };
}

export function resolveOsmArchiveBaseUrl(override?: string): string {
  const raw =
    override ??
    process.env.OSM_ARCHIVE_BASE_URL ??
    (process.env.TILES_CDN_BASE_URL
      ? `${process.env.TILES_CDN_BASE_URL.replace(/\/+$/, '')}/osm-archive`
      : undefined) ??
    DEFAULT_OSM_ARCHIVE_BASE_URL;
  return raw.trim().replace(/\/+$/, '') || DEFAULT_OSM_ARCHIVE_BASE_URL;
}

export function createEmptyOsmLockFile(archiveBaseUrl?: string): OsmLockFile {
  return {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    archiveBaseUrl: resolveOsmArchiveBaseUrl(archiveBaseUrl),
    entries: {},
  };
}

export function computeGeometryStats(geom: GeoJsonMultiPolygon): {
  bbox: GeoBBox;
  polygonCount: number;
  vertexCount: number;
} {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let vertexCount = 0;

  for (const poly of geom.coordinates) {
    for (const ring of poly) {
      vertexCount += ring.length;
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lat < minLat) minLat = lat;
        if (lon > maxLon) maxLon = lon;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }

  const bbox: GeoBBox =
    Number.isFinite(minLon) && Number.isFinite(minLat)
      ? {
          minLon: +minLon.toFixed(5),
          minLat: +minLat.toFixed(5),
          maxLon: +maxLon.toFixed(5),
          maxLat: +maxLat.toFixed(5),
        }
      : { minLon: 0, minLat: 0, maxLon: 0, maxLat: 0 };

  return {
    bbox,
    polygonCount: geom.coordinates.length,
    vertexCount,
  };
}

export function computeGeometrySha256(geom: GeoJsonMultiPolygon): string {
  const canonical = JSON.stringify({
    type: 'MultiPolygon',
    coordinates: geom.coordinates,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function detectOsmLockDrift(
  locked: OsmLockEntry,
  candidateGeom: GeoJsonMultiPolygon,
): OsmDriftDiagnostic {
  const actualSha256 = computeGeometrySha256(candidateGeom);
  const actualStats = computeGeometryStats(candidateGeom);
  const bboxShiftDeg = +Math.max(
    Math.abs(locked.bbox.minLon - actualStats.bbox.minLon),
    Math.abs(locked.bbox.minLat - actualStats.bbox.minLat),
    Math.abs(locked.bbox.maxLon - actualStats.bbox.maxLon),
    Math.abs(locked.bbox.maxLat - actualStats.bbox.maxLat),
  ).toFixed(5);

  const lockedArea = Math.max(
    1e-8,
    (locked.bbox.maxLon - locked.bbox.minLon) * (locked.bbox.maxLat - locked.bbox.minLat),
  );
  const actualArea = Math.max(
    1e-8,
    (actualStats.bbox.maxLon - actualStats.bbox.minLon) *
      (actualStats.bbox.maxLat - actualStats.bbox.minLat),
  );
  const areaRatioDelta = +Math.abs(actualArea / lockedArea - 1).toFixed(4);
  const severeDrift =
    actualSha256 !== locked.sha256 && (bboxShiftDeg > 0.25 || areaRatioDelta > 0.35);

  return {
    osmId: locked.osmId,
    expectedSha256: locked.sha256,
    actualSha256,
    bboxShiftDeg,
    areaRatioDelta,
    severeDrift,
  };
}

export function readOsmLockFile(baseDir: string, archiveBaseUrl?: string): OsmLockFile {
  const lockPath = path.join(baseDir, OSM_LOCK_RELATIVE_PATH);
  if (!fs.existsSync(lockPath)) {
    return createEmptyOsmLockFile(archiveBaseUrl);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<OsmLockFile>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.entries !== 'object') {
      return createEmptyOsmLockFile(archiveBaseUrl);
    }
    return {
      schemaVersion: '1.0.0',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      archiveBaseUrl: resolveOsmArchiveBaseUrl(archiveBaseUrl ?? parsed.archiveBaseUrl),
      entries: { ...(parsed.entries as Record<string, OsmLockEntry>) },
    };
  } catch {
    return createEmptyOsmLockFile(archiveBaseUrl);
  }
}

export function writeOsmLockFile(baseDir: string, lockFile: OsmLockFile): string {
  const lockPath = path.join(baseDir, OSM_LOCK_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  const sortedEntries: Record<string, OsmLockEntry> = {};
  for (const key of Object.keys(lockFile.entries).sort((a, b) => a.localeCompare(b))) {
    sortedEntries[key] = lockFile.entries[key];
  }

  const normalized: OsmLockFile = {
    schemaVersion: '1.0.0',
    updatedAt: new Date().toISOString(),
    archiveBaseUrl: resolveOsmArchiveBaseUrl(lockFile.archiveBaseUrl),
    entries: sortedEntries,
  };

  const tmpPath = `${lockPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, lockPath);
  return lockPath;
}

function isValidMultiPolygon(val: unknown): val is GeoJsonMultiPolygon {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as any).type === 'MultiPolygon' &&
      Array.isArray((val as any).coordinates) &&
      (val as any).coordinates.length > 0,
  );
}

export function readLocalOsmGeometryArchive(
  baseDir: string,
  archiveRelPath = LOCAL_OSM_ARCHIVE_RELATIVE_PATH,
): Map<string, GeoJsonMultiPolygon> {
  const out = new Map<string, GeoJsonMultiPolygon>();
  const archivePath = path.join(baseDir, archiveRelPath);
  if (!fs.existsSync(archivePath)) return out;

  try {
    const rawBuf = fs.readFileSync(archivePath);
    const jsonText = archivePath.endsWith('.gz')
      ? zlib.gunzipSync(rawBuf).toString('utf8')
      : rawBuf.toString('utf8');
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const body =
      parsed && typeof parsed === 'object' && parsed.geometries && typeof parsed.geometries === 'object'
        ? (parsed.geometries as Record<string, unknown>)
        : parsed;
    for (const [k, v] of Object.entries(body || {})) {
      if (isValidMultiPolygon(v)) {
        out.set(k, v);
      }
    }
  } catch {
    // Ignore corrupted archive so caller can re-hydrate from R2 or upstream
  }
  return out;
}

export function writeLocalOsmGeometryArchive(
  baseDir: string,
  geometries: ReadonlyMap<string, GeoJsonMultiPolygon> | Record<string, GeoJsonMultiPolygon>,
  archiveRelPath = LOCAL_OSM_ARCHIVE_RELATIVE_PATH,
): string {
  const archivePath = path.join(baseDir, archiveRelPath);
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });

  const sortedObj: Record<string, GeoJsonMultiPolygon> = {};
  const entries =
    geometries instanceof Map ? Array.from(geometries.entries()) : Object.entries(geometries);
  entries
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([k, v]) => {
      if (isValidMultiPolygon(v)) {
        sortedObj[k] = v;
      }
    });

  const payload = JSON.stringify({
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    geometries: sortedObj,
  });

  const tmpPath = `${archivePath}.${process.pid}.${Date.now()}.tmp`;
  if (archivePath.endsWith('.gz')) {
    fs.writeFileSync(tmpPath, zlib.gzipSync(Buffer.from(payload, 'utf8'), { level: 9 }));
  } else {
    fs.writeFileSync(tmpPath, payload, 'utf8');
  }
  fs.renameSync(tmpPath, archivePath);
  return archivePath;
}

export async function fetchR2OsmGeometryArchive(
  archiveBaseUrl: string,
  archiveFile = DEFAULT_OSM_ARCHIVE_FILE,
  fetchImpl: typeof fetch = fetch,
): Promise<Map<string, GeoJsonMultiPolygon>> {
  const out = new Map<string, GeoJsonMultiPolygon>();
  const cleanBase = archiveBaseUrl.replace(/\/+$/, '');
  const cleanFile = archiveFile.replace(/^\/+/, '');
  const url = `${cleanBase}/${cleanFile}`;

  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/gzip, application/json, */*' },
    });
    if (!res.ok) return out;
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    let text: string;
    // Detect gzip magic bytes 0x1f 0x8b
    if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
      text = zlib.gunzipSync(buf).toString('utf8');
    } else {
      text = buf.toString('utf8');
    }
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const body =
      parsed && typeof parsed === 'object' && parsed.geometries && typeof parsed.geometries === 'object'
        ? (parsed.geometries as Record<string, unknown>)
        : parsed;
    for (const [k, v] of Object.entries(body || {})) {
      if (isValidMultiPolygon(v)) {
        out.set(k, v);
      }
    }
  } catch {
    // R2 archive unreachable or not uploaded yet -> fall back cleanly
  }
  return out;
}

export function buildOsmLockEntry(
  osmId: string,
  geom: GeoJsonMultiPolygon,
  meta: {
    source: OsmLockEntry['source'];
    adminLevel?: number;
    name?: string;
    archiveFile?: string;
  },
): OsmLockEntry {
  const stats = computeGeometryStats(geom);
  return {
    osmId,
    bbox: stats.bbox,
    ...(meta.adminLevel !== undefined ? { adminLevel: meta.adminLevel } : {}),
    ...(meta.name ? { name: meta.name } : {}),
    sha256: computeGeometrySha256(geom),
    polygonCount: stats.polygonCount,
    vertexCount: stats.vertexCount,
    archiveFile: meta.archiveFile ?? DEFAULT_OSM_ARCHIVE_FILE,
    lockedAt: new Date().toISOString(),
    source: meta.source,
  };
}

/**
 * Loads OSM geometries for `requiredIds` using the persistent lockfile + archive hierarchy:
 * 1. Local persistent `.cache/osm-geometries/osm_geometries_v1.json.gz` (SHA-256 verified against `data/cache/osm_lock.json`)
 * 2. Legacy `os.tmpdir()` one-time migration seed (when present on developer workstation)
 * 3. Cloudflare R2 persistent archive (`${lockFile.archiveBaseUrl}/${archiveFile}`)
 * 4. Upstream Nominatim lookup (only for still-missing IDs; checked against `osm_lock.json` for ID drift)
 */
export async function loadOrSyncLockedOsmGeometries(options: {
  baseDir: string;
  requiredIds: string[];
  archiveBaseUrl?: string;
  fetchImpl?: typeof fetch;
  allowUpstreamFetch?: boolean;
  strictLock?: boolean;
  persistUpdates?: boolean;
  chunkDelayMs?: number;
  adminLevelByOsmId?: ReadonlyMap<string, number>;
}): Promise<LoadLockedOsmResult> {
  const {
    baseDir,
    requiredIds,
    archiveBaseUrl,
    fetchImpl = fetch,
    allowUpstreamFetch = true,
    strictLock = false,
    persistUpdates = true,
    chunkDelayMs = 1050,
    adminLevelByOsmId,
  } = options;

  const uniqueIds = Array.from(new Set(requiredIds.filter((id) => /^[RW]\d+$/.test(id))));
  const lockFile = readOsmLockFile(baseDir, archiveBaseUrl);
  const localArchive = readLocalOsmGeometryArchive(baseDir);

  const resolvedMap = new Map<string, GeoJsonMultiPolygon>();
  const driftWarnings: OsmDriftDiagnostic[] = [];
  let fromLocalArchive = 0;
  let fromLegacyTmp = 0;
  let fromR2Archive = 0;
  let fromUpstreamNominatim = 0;
  let archiveDirty = false;
  let lockDirty = false;

  // Step 1: Hydrate from local persistent archive & verify against lock SHA-256
  for (const id of uniqueIds) {
    const geom = localArchive.get(id);
    if (!geom) continue;
    const locked = lockFile.entries[id];
    if (locked) {
      const drift = detectOsmLockDrift(locked, geom);
      if (drift.expectedSha256 !== drift.actualSha256) {
        driftWarnings.push(drift);
        if (strictLock) {
          throw new Error(
            `OSM lock integrity failure for ${id}: local archive sha256=${drift.actualSha256} != locked sha256=${drift.expectedSha256}`,
          );
        }
      }
    } else {
      lockFile.entries[id] = buildOsmLockEntry(id, geom, {
        source: 'local-archive',
        adminLevel: adminLevelByOsmId?.get(id),
      });
      lockDirty = true;
    }
    resolvedMap.set(id, geom);
    fromLocalArchive++;
  }

  // Step 2: One-time migration from legacy os.tmpdir() cache if any IDs are still missing
  let remaining = uniqueIds.filter((id) => !resolvedMap.has(id));
  if (remaining.length > 0 && fs.existsSync(LEGACY_TMP_CACHE_FILE)) {
    try {
      const legacyRaw = JSON.parse(fs.readFileSync(LEGACY_TMP_CACHE_FILE, 'utf8')) as Record<
        string,
        unknown
      >;
      for (const id of remaining) {
        const geom = legacyRaw[id];
        if (!isValidMultiPolygon(geom)) continue;
        const locked = lockFile.entries[id];
        if (locked) {
          const drift = detectOsmLockDrift(locked, geom);
          if (drift.expectedSha256 !== drift.actualSha256) {
            driftWarnings.push(drift);
            if (strictLock) {
              throw new Error(
                `OSM lock integrity failure for ${id}: legacy cache sha256 mismatch`,
              );
            }
          }
        } else {
          lockFile.entries[id] = buildOsmLockEntry(id, geom, {
            source: 'legacy-tmp-migration',
            adminLevel: adminLevelByOsmId?.get(id),
          });
          lockDirty = true;
        }
        resolvedMap.set(id, geom);
        localArchive.set(id, geom);
        fromLegacyTmp++;
        archiveDirty = true;
      }
    } catch (err) {
      if (strictLock) throw err;
    }
  }

  // Step 3: Hydrate missing locked IDs from Cloudflare R2 archive before touching upstream Nominatim
  remaining = uniqueIds.filter((id) => !resolvedMap.has(id));
  if (remaining.length > 0) {
    const archiveFilesToTry = new Set<string>();
    for (const id of remaining) {
      archiveFilesToTry.add(lockFile.entries[id]?.archiveFile || DEFAULT_OSM_ARCHIVE_FILE);
    }

    for (const archiveFile of archiveFilesToTry) {
      const r2Map = await fetchR2OsmGeometryArchive(
        lockFile.archiveBaseUrl,
        archiveFile,
        fetchImpl,
      );
      if (r2Map.size === 0) continue;
      for (const id of remaining) {
        if (resolvedMap.has(id)) continue;
        const geom = r2Map.get(id);
        if (!geom) continue;
        const locked = lockFile.entries[id];
        if (locked) {
          const drift = detectOsmLockDrift(locked, geom);
          if (drift.expectedSha256 !== drift.actualSha256) {
            driftWarnings.push(drift);
            if (strictLock) {
              throw new Error(
                `OSM lock integrity failure for ${id}: R2 archive sha256=${drift.actualSha256} != locked sha256=${drift.expectedSha256}`,
              );
            }
          }
        } else {
          lockFile.entries[id] = buildOsmLockEntry(id, geom, {
            source: 'r2-archive',
            archiveFile,
            adminLevel: adminLevelByOsmId?.get(id),
          });
          lockDirty = true;
        }
        resolvedMap.set(id, geom);
        localArchive.set(id, geom);
        fromR2Archive++;
        archiveDirty = true;
      }
    }
  }

  // Step 4: Fallback to upstream Nominatim ONLY for IDs absent from local & R2 archives
  remaining = uniqueIds.filter((id) => !resolvedMap.has(id));
  if (remaining.length > 0 && allowUpstreamFetch) {
    const upstream = await resolveOsmBoundariesOnEdge(
      remaining,
      {},
      { fetchImpl, chunkDelayMs },
    );
    for (const id of remaining) {
      const geom = upstream[id];
      if (!isValidMultiPolygon(geom)) continue;
      const locked = lockFile.entries[id];
      if (locked) {
        const drift = detectOsmLockDrift(locked, geom);
        if (drift.expectedSha256 !== drift.actualSha256) {
          driftWarnings.push(drift);
          if (strictLock && drift.severeDrift) {
            throw new Error(
              `Severe upstream OSM geometry drift detected for ${id}: bboxShift=${drift.bboxShiftDeg}°, areaRatioDelta=${drift.areaRatioDelta}`,
            );
          }
        }
      } else {
        lockFile.entries[id] = buildOsmLockEntry(id, geom, {
          source: 'nominatim',
          adminLevel: adminLevelByOsmId?.get(id),
        });
        lockDirty = true;
      }
      resolvedMap.set(id, geom);
      localArchive.set(id, geom);
      fromUpstreamNominatim++;
      archiveDirty = true;
    }
  }

  if (persistUpdates) {
    if (archiveDirty) {
      writeLocalOsmGeometryArchive(baseDir, localArchive);
    }
    if (lockDirty) {
      writeOsmLockFile(baseDir, lockFile);
    }
  }

  const geometries: Record<string, GeoJsonMultiPolygon> = {};
  const missingIds: string[] = [];
  for (const id of uniqueIds) {
    const g = resolvedMap.get(id);
    if (g) geometries[id] = g;
    else missingIds.push(id);
  }

  return {
    geometries,
    lockFile,
    stats: {
      requestedCount: uniqueIds.length,
      fromLocalArchive,
      fromLegacyTmp,
      fromR2Archive,
      fromUpstreamNominatim,
      missingIds,
      driftWarnings,
    },
  };
}
