import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverBackendDatasetsFromDisk,
  loadDiskSnapshot,
} from '../src/server/dataImportService';
import {
  loadEpochsConfig,
  resolveEpochPartitions,
  TemporalSpanSample,
} from '../src/server/epochPartitioner';
import { computeDatasetYearBounds } from '../src/shared/atlasDataLayer';
import {
  generateDeterministicBookId,
  generateDeterministicEventId,
  mergeByKey,
} from '../src/shared/dataValidator';
import {
  DataEpochShardMeta,
  DataEpochShardPayload,
  DataShardCollectionCounts,
  DataShardIndex,
  DataShardPresetMeta,
} from '../src/types/dataShards';
import {
  AtlasImportBundle,
  BookListItem,
  CustomHistoricalEvent,
  GeoBBox,
  ImportedMortalityCatastropheRecord,
  ImportedNightLightNodeRecord,
  ImportedPolityRecord,
  ImportedPopulationNodeRecord,
  ImportedSpeciesDiscoveryRecord,
  ImportedTerritoryRecord,
  ImportedTransportRouteRecord,
  SpaceMission,
} from '../src/types/history';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const DEFAULT_DATA_CDN_BASE_URL = '/data';

export function resolveDataPublicBaseUrl(rawOverride?: string): string {
  const candidate =
    rawOverride !== undefined
      ? rawOverride
      : process.env.DATA_CDN_BASE_URL ?? process.env.VITE_DATA_CDN_BASE_URL;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  const effective = trimmed || DEFAULT_DATA_CDN_BASE_URL;
  return effective.replace(/\/+$/, '');
}

export function buildDataShardPublicUrl(relPath: string, rawBaseUrl?: string): string {
  const base = resolveDataPublicBaseUrl(rawBaseUrl);
  const cleanRel = relPath.replace(/^\/+/, '');
  return `${base}/${cleanRel}`;
}

function sha256Prefix12(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 12);
}

function intervalsOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return Math.max(a0, b0) <= Math.min(a1, b1);
}

function readDatasetPresetsFromDisk(baseDir: string): DataShardPresetMeta[] {
  const datasetsDir = path.join(baseDir, 'data', 'datasets');
  if (!fs.existsSync(datasetsDir)) return [];

  const presets: DataShardPresetMeta[] = [];
  const entries = fs
    .readdirSync(datasetsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  for (const fileName of entries) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(datasetsDir, fileName), 'utf8')) as any;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      if (Array.isArray(parsed.bodies) && !Array.isArray(parsed.polities)) continue;
      const meta = parsed.datasetMeta;
      if (!meta || typeof meta !== 'object' || typeof meta.id !== 'string') continue;

      const bounds = computeDatasetYearBounds(parsed as Partial<AtlasImportBundle>) ?? {
        minYear: typeof meta.defaultYear === 'number' ? meta.defaultYear : -454,
        maxYear: typeof meta.defaultYear === 'number' ? meta.defaultYear : -454,
      };
      presets.push({
        id: meta.id,
        nameZh: String(meta.nameZh || meta.labelZh || meta.id),
        nameEn: String(meta.nameEn || meta.labelEn || meta.id),
        nameDe: String(meta.nameDe || meta.nameEn || meta.labelEn || meta.id),
        defaultYear: typeof meta.defaultYear === 'number' ? meta.defaultYear : bounds.minYear,
        minYear: bounds.minYear,
        maxYear: bounds.maxYear,
        cameraCenter:
          Array.isArray(meta.cameraCenter) && meta.cameraCenter.length === 2
            ? [Number(meta.cameraCenter[0]), Number(meta.cameraCenter[1])]
            : [23.72, 37.98],
        cameraZoom: typeof meta.cameraZoom === 'number' ? meta.cameraZoom : 4.8,
      });
    } catch {
      // Skip malformed dataset files
    }
  }
  return presets;
}

function readSolarSystemSpaceMissions(baseDir: string): SpaceMission[] {
  const solarPath = path.join(baseDir, 'data', 'datasets', 'solar_system.json');
  if (!fs.existsSync(solarPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(solarPath, 'utf8')) as any;
    return Array.isArray(parsed?.spaceMissions) ? (parsed.spaceMissions as SpaceMission[]) : [];
  } catch {
    return [];
  }
}

function computeShardBBox(payload: {
  polities: ImportedPolityRecord[];
  territories: ImportedTerritoryRecord[];
  populationNodes: ImportedPopulationNodeRecord[];
  nightLightNodes: ImportedNightLightNodeRecord[];
  transportRoutes: ImportedTransportRouteRecord[];
  speciesDiscoveries: ImportedSpeciesDiscoveryRecord[];
  mortalityCatastrophes: ImportedMortalityCatastropheRecord[];
  customEvents: CustomHistoricalEvent[];
}): GeoBBox | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const pushPt = (lon: number, lat: number) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  };

  for (const p of payload.polities) {
    if (Array.isArray(p.capitalCoords) && p.capitalCoords.length === 2) {
      pushPt(p.capitalCoords[0], p.capitalCoords[1]);
    }
  }
  for (const t of payload.territories) {
    if (t.approxBBox) {
      pushPt(t.approxBBox.minLon, t.approxBBox.minLat);
      pushPt(t.approxBBox.maxLon, t.approxBBox.maxLat);
    }
  }
  for (const n of payload.populationNodes) {
    if (Array.isArray(n.center) && n.center.length === 2) pushPt(n.center[0], n.center[1]);
  }
  for (const nl of payload.nightLightNodes) {
    if (Array.isArray(nl.coords) && nl.coords.length === 2) pushPt(nl.coords[0], nl.coords[1]);
  }
  for (const r of payload.transportRoutes) {
    for (const wp of r.waypoints) pushPt(wp[0], wp[1]);
  }
  for (const sp of payload.speciesDiscoveries) {
    if (Array.isArray(sp.coords) && sp.coords.length === 2) pushPt(sp.coords[0], sp.coords[1]);
  }
  for (const c of payload.mortalityCatastrophes) {
    if (Array.isArray(c.coords) && c.coords.length === 2) pushPt(c.coords[0], c.coords[1]);
  }
  for (const ev of payload.customEvents) {
    if (ev.bbox) {
      pushPt(ev.bbox.minLon, ev.bbox.minLat);
      pushPt(ev.bbox.maxLon, ev.bbox.maxLat);
    } else if (Array.isArray(ev.coords) && ev.coords.length === 2) {
      pushPt(ev.coords[0], ev.coords[1]);
    }
  }

  if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) {
    return null;
  }
  return {
    minLon: +minLon.toFixed(4),
    minLat: +minLat.toFixed(4),
    maxLon: +maxLon.toFixed(4),
    maxLat: +maxLat.toFixed(4),
  };
}

function eventOverlapsWindow(ev: CustomHistoricalEvent, minYear: number, maxYear: number): boolean {
  const s = typeof ev.startYear === 'number' ? ev.startYear : ev.year;
  const e = typeof ev.endYear === 'number' ? ev.endYear : s;
  if (typeof s !== 'number' || typeof e !== 'number') return true;
  return intervalsOverlap(Math.min(s, e), Math.max(s, e), minYear, maxYear);
}

function bookOverlapsWindow(b: BookListItem, minYear: number, maxYear: number): boolean {
  const s = typeof b.startYear === 'number' ? b.startYear : b.year;
  const e = typeof b.endYear === 'number' ? b.endYear : s;
  if (typeof s !== 'number' || typeof e !== 'number') return true;
  return intervalsOverlap(Math.min(s, e), Math.max(s, e), minYear, maxYear);
}

export interface PackDataShardsOptions {
  baseDir?: string;
  outputDir?: string;
  dataBaseUrl?: string;
}

export interface PackDataShardsResult {
  index: DataShardIndex;
  indexPath: string;
  indexByteLength: number;
  shardPaths: string[];
}

/**
 * Offline business-attribute shard compiler (`npm run data:pack`):
 * Compiles `data/datasets/*.json` + `data/imports/atlas_bundle.json` + sidecar events/books into:
 * - `public/data/index.json` (< 10 KB global bounds, presets, epoch descriptors & content hashes)
 * - `public/data/epochs/<epoch_id>.json` (lazy-loadable per-epoch attribute shards)
 */
export function packDataShards(options: PackDataShardsOptions = {}): PackDataShardsResult {
  const baseDir = options.baseDir ?? ROOT_DIR;
  const outputDir = options.outputDir ?? path.join(baseDir, 'public', 'data');
  const epochsOutDir = path.join(outputDir, 'epochs');
  const dataBaseUrl = resolveDataPublicBaseUrl(options.dataBaseUrl);

  const detected = discoverBackendDatasetsFromDisk(baseDir);
  const diskSnapshot = loadDiskSnapshot(baseDir);
  const ds = detected.mergedBundle;
  const imp = diskSnapshot.bundle;

  const polities = mergeByKey(ds.polities, imp.polities, (x) => x.id);
  const territories = mergeByKey(ds.territories, imp.territories, (x) => x.id);
  const populationNodes = mergeByKey(ds.populationNodes, imp.populationNodes, (x) => x.id);
  const nightLightNodes = mergeByKey(ds.nightLightNodes, imp.nightLightNodes, (x) => x.id);
  const transportRoutes = mergeByKey(ds.transportRoutes, imp.transportRoutes, (x) => x.id);
  const speciesDiscoveries = mergeByKey(ds.speciesDiscoveries, imp.speciesDiscoveries, (x) => x.id);
  const mortalityCatastrophes = mergeByKey(
    ds.mortalityCatastrophes,
    imp.mortalityCatastrophes,
    (x) => x.id,
  );
  const spaceMissions = mergeByKey(
    mergeByKey(readSolarSystemSpaceMissions(baseDir), ds.spaceMissions, (x) => x.id),
    imp.spaceMissions,
    (x) => x.id,
  );
  const customEvents = mergeByKey(
    mergeByKey(ds.customEvents, imp.customEvents, (ev) => ev.id || generateDeterministicEventId(ev)),
    diskSnapshot.customEvents,
    (ev) => ev.id || generateDeterministicEventId(ev),
  );
  const books = mergeByKey(
    mergeByKey(ds.books, imp.books, (b) => b.id || generateDeterministicBookId(b)),
    diskSnapshot.books,
    (b) => b.id || generateDeterministicBookId(b),
  );

  // Collect extra spans from non-polity business attributes so standalone eras also receive epoch shards
  const extraSpans: TemporalSpanSample[] = [];
  for (const n of populationNodes) {
    extraSpans.push({
      fromYear: n.validFrom,
      toYear: n.validTo,
      lon: n.center?.[0],
      lat: n.center?.[1],
    });
  }
  for (const nl of nightLightNodes) {
    extraSpans.push({
      fromYear: nl.validFrom,
      toYear: nl.validTo,
      lon: nl.coords?.[0],
      lat: nl.coords?.[1],
    });
  }
  for (const r of transportRoutes) {
    const wp = r.waypoints[0];
    extraSpans.push({ fromYear: r.openedYear, toYear: r.closedYear, lon: wp?.[0], lat: wp?.[1] });
  }
  for (const sp of speciesDiscoveries) {
    extraSpans.push({ fromYear: sp.discoveryYear, toYear: sp.discoveryYear, lon: sp.coords[0], lat: sp.coords[1] });
  }
  for (const cat of mortalityCatastrophes) {
    extraSpans.push({ fromYear: cat.startYear, toYear: cat.endYear, lon: cat.coords[0], lat: cat.coords[1] });
  }
  for (const ev of customEvents) {
    const s = typeof ev.startYear === 'number' ? ev.startYear : ev.year;
    const e = typeof ev.endYear === 'number' ? ev.endYear : s;
    if (typeof s === 'number' && typeof e === 'number') {
      extraSpans.push({ fromYear: s, toYear: e, lon: ev.coords?.[0], lat: ev.coords?.[1] });
    }
  }

  const epochsConfig = loadEpochsConfig(baseDir);
  const partitions = resolveEpochPartitions(polities, territories, epochsConfig, extraSpans);

  fs.mkdirSync(epochsOutDir, { recursive: true });

  const epochMetas: DataEpochShardMeta[] = [];
  const shardPaths: string[] = [];
  const writtenShardFiles = new Set<string>();

  for (const ep of partitions) {
    const epPolities = polities.filter((p) =>
      intervalsOverlap(p.startYear, p.endYear, ep.minYear, ep.maxYear),
    );
    const epTerritories = territories.filter((t) =>
      intervalsOverlap(t.validFrom, t.validTo, ep.minYear, ep.maxYear),
    );
    const epPopNodes = populationNodes.filter((n) =>
      intervalsOverlap(n.validFrom, n.validTo, ep.minYear, ep.maxYear),
    );
    const epNightNodes = nightLightNodes.filter((nl) =>
      intervalsOverlap(nl.validFrom, nl.validTo, ep.minYear, ep.maxYear),
    );
    const epRoutes = transportRoutes.filter((r) =>
      intervalsOverlap(r.openedYear, r.closedYear, ep.minYear, ep.maxYear),
    );
    const epSpecies = speciesDiscoveries.filter((sp) =>
      intervalsOverlap(sp.discoveryYear, sp.discoveryYear, ep.minYear, ep.maxYear),
    );
    const epCatastrophes = mortalityCatastrophes.filter((c) =>
      intervalsOverlap(c.startYear, c.endYear, ep.minYear, ep.maxYear),
    );
    const epMissions = spaceMissions.filter((m) =>
      intervalsOverlap(m.launchYear, m.arrivalYear, ep.minYear, ep.maxYear),
    );
    const epEvents = customEvents.filter((ev) => eventOverlapsWindow(ev, ep.minYear, ep.maxYear));
    const epBooks = books.filter((b) => bookOverlapsWindow(b, ep.minYear, ep.maxYear));

    const bbox = computeShardBBox({
      polities: epPolities,
      territories: epTerritories,
      populationNodes: epPopNodes,
      nightLightNodes: epNightNodes,
      transportRoutes: epRoutes,
      speciesDiscoveries: epSpecies,
      mortalityCatastrophes: epCatastrophes,
      customEvents: epEvents,
    });

    const coreBody = {
      schemaVersion: '1.0.0' as const,
      epochId: ep.id,
      labelEn: ep.labelEn,
      labelZh: ep.labelZh,
      minYear: ep.minYear,
      maxYear: ep.maxYear,
      bbox,
      polities: epPolities,
      territories: epTerritories,
      populationNodes: epPopNodes,
      nightLightNodes: epNightNodes,
      transportRoutes: epRoutes,
      speciesDiscoveries: epSpecies,
      mortalityCatastrophes: epCatastrophes,
      spaceMissions: epMissions,
      customEvents: epEvents,
      books: epBooks,
    };
    const hash = sha256Prefix12(JSON.stringify(coreBody));
    const fullPayload: DataEpochShardPayload = {
      ...coreBody,
      hash,
    };

    const jsonText = JSON.stringify(fullPayload);
    const shardFileName = `${ep.id}.json`;
    const relPath = `epochs/${shardFileName}`;
    const fullPath = path.join(epochsOutDir, shardFileName);
    fs.writeFileSync(fullPath, jsonText, 'utf8');
    writtenShardFiles.add(shardFileName);
    shardPaths.push(fullPath);

    const counts: DataShardCollectionCounts = {
      polities: epPolities.length,
      territories: epTerritories.length,
      populationNodes: epPopNodes.length,
      nightLightNodes: epNightNodes.length,
      transportRoutes: epRoutes.length,
      speciesDiscoveries: epSpecies.length,
      mortalityCatastrophes: epCatastrophes.length,
      spaceMissions: epMissions.length,
      customEvents: epEvents.length,
      books: epBooks.length,
    };

    epochMetas.push({
      id: ep.id,
      url: buildDataShardPublicUrl(relPath, dataBaseUrl),
      fileName: relPath,
      labelEn: ep.labelEn,
      labelZh: ep.labelZh,
      minYear: ep.minYear,
      maxYear: ep.maxYear,
      hash,
      byteLength: Buffer.byteLength(jsonText, 'utf8'),
      bbox,
      counts,
    });
  }

  // Prune stale shard files left over from removed epochs
  for (const existing of fs.readdirSync(epochsOutDir)) {
    if (existing.endsWith('.json') && !writtenShardFiles.has(existing)) {
      fs.rmSync(path.join(epochsOutDir, existing), { force: true });
    }
  }

  const globalBounds = computeDatasetYearBounds({
    polities,
    territories,
    populationNodes,
    nightLightNodes,
    transportRoutes,
    speciesDiscoveries,
    mortalityCatastrophes,
    spaceMissions,
    customEvents,
  }) ?? { minYear: -1600, maxYear: 180 };

  const presets = readDatasetPresetsFromDisk(baseDir);
  const globalCounts: DataShardCollectionCounts = {
    polities: polities.length,
    territories: territories.length,
    populationNodes: populationNodes.length,
    nightLightNodes: nightLightNodes.length,
    transportRoutes: transportRoutes.length,
    speciesDiscoveries: speciesDiscoveries.length,
    mortalityCatastrophes: mortalityCatastrophes.length,
    spaceMissions: spaceMissions.length,
    customEvents: customEvents.length,
    books: books.length,
  };

  const contentHash = sha256Prefix12(
    JSON.stringify({
      globalBounds,
      presets,
      epochs: epochMetas.map((e) => ({ id: e.id, hash: e.hash, minYear: e.minYear, maxYear: e.maxYear })),
    }),
  );

  const index: DataShardIndex = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    dataBaseUrl,
    globalBounds,
    presets,
    epochs: epochMetas,
    globalCounts,
    contentHash,
  };

  const indexText = JSON.stringify(index);
  const indexPath = path.join(outputDir, 'index.json');
  fs.writeFileSync(indexPath, indexText, 'utf8');
  const indexByteLength = Buffer.byteLength(indexText, 'utf8');

  return {
    index,
    indexPath,
    indexByteLength,
    shardPaths,
  };
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const res = packDataShards();
  const shardSummary = res.index.epochs
    .map((e) => `${e.id}(${(e.byteLength / 1024).toFixed(1)}KB, #${e.hash})`)
    .join(', ');
  console.log(
    `[data:pack] index.json (${(res.indexByteLength / 1024).toFixed(2)} KB, bounds [${res.index.globalBounds.minYear}, ${res.index.globalBounds.maxYear}], ${res.index.presets.length} presets) + ${res.index.epochs.length} epoch shards: ${shardSummary}`,
  );
}
