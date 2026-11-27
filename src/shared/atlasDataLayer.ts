import solarSystemRaw from '../../data/datasets/solar_system.json';
import {
  DataEpochShardPayload,
  DataShardIndex,
} from '../types/dataShards';
import {
  AtlasImportBundle,
  CelestialBodySpec,
  CustomHistoricalEvent,
  ImportedMortalityCatastropheRecord,
  ImportedNightLightNodeRecord,
  ImportedPolityRecord,
  ImportedPopulationNodeRecord,
  ImportedSpeciesDiscoveryRecord,
  ImportedTerritoryRecord,
  ImportedTransportRouteRecord,
  SpaceMission,
} from '../types/history';
import { getBuiltinDatasetFiles } from './datasetBootstrap';

export interface AtlasDatasetPreset {
  id: string;
  nameZh: string;
  nameEn: string;
  nameDe: string;
  defaultYear: number;
  minYear: number;
  maxYear: number;
  cameraCenter: [number, number];
  cameraZoom: number;
}

export interface RawDatasetFile extends AtlasImportBundle {
  datasetMeta?: {
    id: string;
    nameZh: string;
    nameEn: string;
    nameDe: string;
    defaultYear: number;
    cameraCenter: [number, number];
    cameraZoom: number;
  };
}

interface RawSolarSystemFile {
  schemaVersion: string;
  bodies: CelestialBodySpec[];
  spaceMissions: SpaceMission[];
}

const BUILTIN_DATASET_FILES: RawDatasetFile[] = getBuiltinDatasetFiles();

function fnv1aDigestHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a deterministic geometry/style content digest for a territory record so the frontend
 * can distinguish compiled PMTiles base territories from hot-reloaded additions or modifications.
 */
export function computeTerritoryCompileDigest(t: {
  id: string;
  polityId?: string;
  validFrom: number;
  validTo: number;
  tier: string;
  sovereigntyPriority?: number;
  osmIds: string[];
}): string {
  const canonical = [
    t.id,
    t.polityId ?? '',
    String(t.validFrom),
    String(t.validTo),
    t.tier,
    String(t.sovereigntyPriority ?? 0),
    t.osmIds.slice().sort().join(','),
  ].join('|');
  return fnv1aDigestHex(canonical);
}

/**
 * Computes a deterministic render-relevant content digest for a polity phase record.
 */
export function computePolityCompileDigest(p: {
  id: string;
  polityGroupId?: string;
  startYear: number;
  endYear: number;
  representativeColor: string;
  borderColor: string;
  boundaryMode?: string;
  coreZones?: unknown[];
  influenceZones?: unknown[];
}): string {
  const canonical = [
    p.id,
    p.polityGroupId ?? '',
    String(p.startYear),
    String(p.endYear),
    p.representativeColor.toUpperCase(),
    p.borderColor.toUpperCase(),
    p.boundaryMode ?? 'demarcated',
    p.coreZones ? JSON.stringify(p.coreZones) : '',
    p.influenceZones ? JSON.stringify(p.influenceZones) : '',
  ].join('|');
  return fnv1aDigestHex(canonical);
}

const SOLAR_SYSTEM_FILE = solarSystemRaw as unknown as RawSolarSystemFile;

function mergeById<T extends { id: string }>(...lists: Array<T[] | undefined>): T[] {
  const out: T[] = [];
  const indexById = new Map<string, number>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item.id !== 'string') continue;
      const existing = indexById.get(item.id);
      if (existing !== undefined) {
        out[existing] = item;
      } else {
        indexById.set(item.id, out.length);
        out.push(item);
      }
    }
  }
  return out;
}

const BUILTIN_MERGED_BUNDLE: AtlasImportBundle = {
  schemaVersion: '1.0.0',
  polities: mergeById<ImportedPolityRecord>(...BUILTIN_DATASET_FILES.map((d) => d.polities)),
  territories: mergeById<ImportedTerritoryRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.territories),
  ),
  populationNodes: mergeById<ImportedPopulationNodeRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.populationNodes),
  ),
  nightLightNodes: mergeById<ImportedNightLightNodeRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.nightLightNodes),
  ),
  transportRoutes: mergeById<ImportedTransportRouteRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.transportRoutes),
  ),
  speciesDiscoveries: mergeById<ImportedSpeciesDiscoveryRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.speciesDiscoveries),
  ),
  mortalityCatastrophes: mergeById<ImportedMortalityCatastropheRecord>(
    ...BUILTIN_DATASET_FILES.map((d) => d.mortalityCatastrophes),
  ),
  spaceMissions: mergeById<SpaceMission>(
    SOLAR_SYSTEM_FILE.spaceMissions,
    ...BUILTIN_DATASET_FILES.map((d) => d.spaceMissions),
  ),
  customEvents: [
    ...BUILTIN_DATASET_FILES.flatMap((d) => (Array.isArray(d.customEvents) ? d.customEvents : [])),
  ],
  books: [...BUILTIN_DATASET_FILES.flatMap((d) => (Array.isArray(d.books) ? d.books : []))],
};

let shardIndexMeta: DataShardIndex | null = null;
const loadedEpochShards = new Map<string, DataEpochShardPayload>();
let backendDatasetsBundle: AtlasImportBundle | null = null;
let runtimeImportedBundle: AtlasImportBundle | null = null;
const dataLayerListeners = new Set<() => void>();

interface CachedActiveLayer {
  polities: ImportedPolityRecord[];
  territories: ImportedTerritoryRecord[];
  populationNodes: ImportedPopulationNodeRecord[];
  nightLightNodes: ImportedNightLightNodeRecord[];
  transportRoutes: ImportedTransportRouteRecord[];
  speciesDiscoveries: ImportedSpeciesDiscoveryRecord[];
  mortalityCatastrophes: ImportedMortalityCatastropheRecord[];
  spaceMissions: SpaceMission[];
  customEvents: CustomHistoricalEvent[];
  bounds: { minYear: number; maxYear: number } | null;
}

let cachedActiveLayer: CachedActiveLayer | null = null;

function invalidateActiveLayerCache(): void {
  cachedActiveLayer = null;
}

function getCachedActiveLayer(): CachedActiveLayer {
  if (cachedActiveLayer) return cachedActiveLayer;

  const shardList = Array.from(loadedEpochShards.values());

  const polities = mergeById<ImportedPolityRecord>(
    BUILTIN_MERGED_BUNDLE.polities,
    ...shardList.map((s) => s.polities),
    backendDatasetsBundle?.polities,
    runtimeImportedBundle?.polities,
  );
  const territories = mergeById<ImportedTerritoryRecord>(
    BUILTIN_MERGED_BUNDLE.territories,
    ...shardList.map((s) => s.territories),
    backendDatasetsBundle?.territories,
    runtimeImportedBundle?.territories,
  );
  const populationNodes = mergeById<ImportedPopulationNodeRecord>(
    BUILTIN_MERGED_BUNDLE.populationNodes,
    ...shardList.map((s) => s.populationNodes),
    backendDatasetsBundle?.populationNodes,
    runtimeImportedBundle?.populationNodes,
  );
  const nightLightNodes = mergeById<ImportedNightLightNodeRecord>(
    BUILTIN_MERGED_BUNDLE.nightLightNodes,
    ...shardList.map((s) => s.nightLightNodes),
    backendDatasetsBundle?.nightLightNodes,
    runtimeImportedBundle?.nightLightNodes,
  );
  const transportRoutes = mergeById<ImportedTransportRouteRecord>(
    BUILTIN_MERGED_BUNDLE.transportRoutes,
    ...shardList.map((s) => s.transportRoutes),
    backendDatasetsBundle?.transportRoutes,
    runtimeImportedBundle?.transportRoutes,
  );
  const speciesDiscoveries = mergeById<ImportedSpeciesDiscoveryRecord>(
    BUILTIN_MERGED_BUNDLE.speciesDiscoveries,
    ...shardList.map((s) => s.speciesDiscoveries),
    backendDatasetsBundle?.speciesDiscoveries,
    runtimeImportedBundle?.speciesDiscoveries,
  );
  const mortalityCatastrophes = mergeById<ImportedMortalityCatastropheRecord>(
    BUILTIN_MERGED_BUNDLE.mortalityCatastrophes,
    ...shardList.map((s) => s.mortalityCatastrophes),
    backendDatasetsBundle?.mortalityCatastrophes,
    runtimeImportedBundle?.mortalityCatastrophes,
  );
  const spaceMissions = mergeById<SpaceMission>(
    BUILTIN_MERGED_BUNDLE.spaceMissions,
    ...shardList.map((s) => s.spaceMissions),
    backendDatasetsBundle?.spaceMissions,
    runtimeImportedBundle?.spaceMissions,
  );
  const customEvents: CustomHistoricalEvent[] = [...(BUILTIN_MERGED_BUNDLE.customEvents || [])];
  const seen = new Set(customEvents.map((e) => e.id).filter(Boolean));
  for (const source of [
    ...shardList.map((s) => s.customEvents),
    backendDatasetsBundle?.customEvents,
    runtimeImportedBundle?.customEvents,
  ]) {
    if (!Array.isArray(source)) continue;
    for (const ev of source) {
      if (ev.id && seen.has(ev.id)) continue;
      if (ev.id) seen.add(ev.id);
      customEvents.push(ev);
    }
  }

  const computedBounds = computeBoundsFromLists(
    polities,
    territories,
    populationNodes,
    nightLightNodes,
    transportRoutes,
    speciesDiscoveries,
    mortalityCatastrophes,
    spaceMissions,
    customEvents,
  );

  let bounds = computedBounds;
  if (shardIndexMeta?.globalBounds) {
    bounds = bounds
      ? {
          minYear: Math.min(bounds.minYear, shardIndexMeta.globalBounds.minYear),
          maxYear: Math.max(bounds.maxYear, shardIndexMeta.globalBounds.maxYear),
        }
      : { ...shardIndexMeta.globalBounds };
  }

  cachedActiveLayer = {
    polities,
    territories,
    populationNodes,
    nightLightNodes,
    transportRoutes,
    speciesDiscoveries,
    mortalityCatastrophes,
    spaceMissions,
    customEvents,
    bounds,
  };
  return cachedActiveLayer;
}

export function subscribeAtlasDataLayer(listener: () => void): () => void {
  dataLayerListeners.add(listener);
  return () => {
    dataLayerListeners.delete(listener);
  };
}

export function setDataShardIndexMetadata(index: DataShardIndex | null): void {
  shardIndexMeta = index;
  invalidateActiveLayerCache();
  dataLayerListeners.forEach((cb) => cb());
}

export function getDataShardIndexMetadata(): DataShardIndex | null {
  return shardIndexMeta;
}

export function mergeLoadedEpochShard(shard: DataEpochShardPayload): void {
  const prev = loadedEpochShards.get(shard.epochId);
  if (prev && prev.hash === shard.hash) {
    return;
  }
  loadedEpochShards.set(shard.epochId, shard);
  invalidateActiveLayerCache();
  dataLayerListeners.forEach((cb) => cb());
}

export function getLoadedEpochShardIds(): string[] {
  return Array.from(loadedEpochShards.keys()).sort((a, b) => a.localeCompare(b));
}

export function resetLoadedEpochShards(): void {
  shardIndexMeta = null;
  loadedEpochShards.clear();
  invalidateActiveLayerCache();
  dataLayerListeners.forEach((cb) => cb());
}

export function setBackendDatasetsBundle(bundle: AtlasImportBundle | null | undefined): void {
  backendDatasetsBundle = bundle ?? null;
  invalidateActiveLayerCache();
  dataLayerListeners.forEach((cb) => cb());
}

export function setRuntimeImportedBundle(bundle: AtlasImportBundle | null | undefined): void {
  runtimeImportedBundle = bundle ?? null;
  invalidateActiveLayerCache();
  dataLayerListeners.forEach((cb) => cb());
}

export function getRuntimeImportedBundle(): AtlasImportBundle | null {
  return runtimeImportedBundle;
}

export function getBuiltinDatasetsBundle(): AtlasImportBundle {
  return BUILTIN_MERGED_BUNDLE;
}

export function getBackendDetectedDatasetSummary(): {
  datasetIds: string[];
  mergedBundle: AtlasImportBundle;
} {
  const datasetIds = BUILTIN_DATASET_FILES.map((ds, idx) =>
    ds.datasetMeta?.id ? ds.datasetMeta.id : `dataset_${idx + 1}`,
  );
  return {
    datasetIds,
    mergedBundle: BUILTIN_MERGED_BUNDLE,
  };
}

export function getPolityPhases(extraBundle?: AtlasImportBundle | null): ImportedPolityRecord[] {
  const base = getCachedActiveLayer().polities;
  if (!extraBundle?.polities?.length) return base;
  return mergeById<ImportedPolityRecord>(base, extraBundle.polities);
}

export function getTerritoryRegions(
  extraBundle?: AtlasImportBundle | null,
): ImportedTerritoryRecord[] {
  const base = getCachedActiveLayer().territories;
  if (!extraBundle?.territories?.length) return base;
  return mergeById<ImportedTerritoryRecord>(base, extraBundle.territories);
}

export function getPopulationNodes(
  extraBundle?: AtlasImportBundle | null,
): ImportedPopulationNodeRecord[] {
  const base = getCachedActiveLayer().populationNodes;
  if (!extraBundle?.populationNodes?.length) return base;
  return mergeById<ImportedPopulationNodeRecord>(base, extraBundle.populationNodes);
}

export function getNightLightNodes(
  extraBundle?: AtlasImportBundle | null,
): ImportedNightLightNodeRecord[] {
  const base = getCachedActiveLayer().nightLightNodes;
  if (!extraBundle?.nightLightNodes?.length) return base;
  return mergeById<ImportedNightLightNodeRecord>(base, extraBundle.nightLightNodes);
}

export function getTransportRoutes(
  extraBundle?: AtlasImportBundle | null,
): ImportedTransportRouteRecord[] {
  const base = getCachedActiveLayer().transportRoutes;
  if (!extraBundle?.transportRoutes?.length) return base;
  return mergeById<ImportedTransportRouteRecord>(base, extraBundle.transportRoutes);
}

export function getSpeciesDiscoveries(
  extraBundle?: AtlasImportBundle | null,
): ImportedSpeciesDiscoveryRecord[] {
  const base = getCachedActiveLayer().speciesDiscoveries;
  if (!extraBundle?.speciesDiscoveries?.length) return base;
  return mergeById<ImportedSpeciesDiscoveryRecord>(base, extraBundle.speciesDiscoveries);
}

export function getMortalityCatastrophes(
  extraBundle?: AtlasImportBundle | null,
): ImportedMortalityCatastropheRecord[] {
  const base = getCachedActiveLayer().mortalityCatastrophes;
  if (!extraBundle?.mortalityCatastrophes?.length) return base;
  return mergeById<ImportedMortalityCatastropheRecord>(base, extraBundle.mortalityCatastrophes);
}

export function getSolarSystemBodies(): CelestialBodySpec[] {
  return SOLAR_SYSTEM_FILE.bodies;
}

export function getSpaceMissions(extraBundle?: AtlasImportBundle | null): SpaceMission[] {
  const base = getCachedActiveLayer().spaceMissions;
  if (!extraBundle?.spaceMissions?.length) return base;
  return mergeById<SpaceMission>(base, extraBundle.spaceMissions);
}

export function getCustomHistoricalEvents(
  extraEvents?: CustomHistoricalEvent[],
  extraBundle?: AtlasImportBundle | null,
): CustomHistoricalEvent[] {
  const base = getCachedActiveLayer().customEvents;
  if (!extraEvents?.length && !extraBundle?.customEvents?.length) return base;

  const combined: CustomHistoricalEvent[] = [...base];
  const seen = new Set(combined.map((e) => e.id).filter(Boolean));
  for (const source of [extraEvents, extraBundle?.customEvents]) {
    if (!Array.isArray(source)) continue;
    for (const ev of source) {
      if (ev.id && seen.has(ev.id)) continue;
      if (ev.id) seen.add(ev.id);
      combined.push(ev);
    }
  }
  return combined;
}

function computeBoundsFromLists(
  polities: ImportedPolityRecord[],
  territories: ImportedTerritoryRecord[],
  popNodes: ImportedPopulationNodeRecord[],
  nightNodes: ImportedNightLightNodeRecord[],
  routes: ImportedTransportRouteRecord[],
  species: ImportedSpeciesDiscoveryRecord[],
  catastrophes: ImportedMortalityCatastropheRecord[],
  missions: SpaceMission[],
  customEvents: CustomHistoricalEvent[],
): { minYear: number; maxYear: number } | null {
  let minYear = Infinity;
  let maxYear = -Infinity;

  const pushYear = (y: unknown) => {
    if (typeof y === 'number' && Number.isFinite(y)) {
      if (y < minYear) minYear = y;
      if (y > maxYear) maxYear = y;
    }
  };

  for (const p of polities) {
    pushYear(p.startYear);
    pushYear(p.endYear);
  }
  for (const t of territories) {
    pushYear(t.validFrom);
    pushYear(t.validTo);
  }
  for (const n of popNodes) {
    pushYear(n.validFrom);
    pushYear(n.validTo);
  }
  for (const nl of nightNodes) {
    pushYear(nl.validFrom);
    pushYear(nl.validTo);
  }
  for (const r of routes) {
    pushYear(r.openedYear);
    pushYear(r.closedYear);
  }
  for (const sp of species) {
    pushYear(sp.discoveryYear);
  }
  for (const c of catastrophes) {
    pushYear(c.startYear);
    pushYear(c.endYear);
  }
  for (const sm of missions) {
    pushYear(sm.launchYear);
    pushYear(sm.arrivalYear);
  }
  for (const ce of customEvents) {
    pushYear(ce.year);
    pushYear(ce.startYear);
    pushYear(ce.endYear);
  }

  if (!Number.isFinite(minYear) || !Number.isFinite(maxYear)) {
    return null;
  }
  return {
    minYear: Math.round(minYear),
    maxYear: Math.round(maxYear),
  };
}

/**
 * Dynamically derives the `[minYear, maxYear]` window strictly from the records present in a dataset bundle
 * (or returns the O(1) cached bounds of the active merged data layer when omitted).
 */
export function computeDatasetYearBounds(
  bundle?: Partial<AtlasImportBundle> | null,
): { minYear: number; maxYear: number } | null {
  if (!bundle) {
    return getCachedActiveLayer().bounds;
  }
  return computeBoundsFromLists(
    bundle.polities || [],
    bundle.territories || [],
    bundle.populationNodes || [],
    bundle.nightLightNodes || [],
    bundle.transportRoutes || [],
    bundle.speciesDiscoveries || [],
    bundle.mortalityCatastrophes || [],
    bundle.spaceMissions || [],
    bundle.customEvents || [],
  );
}

export function getAtlasDatasetPresets(): AtlasDatasetPreset[] {
  const byId = new Map<string, AtlasDatasetPreset>();
  for (const ds of BUILTIN_DATASET_FILES) {
    const meta = ds.datasetMeta;
    if (!meta) continue;
    const bounds = computeDatasetYearBounds(ds) ?? {
      minYear: meta.defaultYear,
      maxYear: meta.defaultYear,
    };
    byId.set(meta.id, {
      id: meta.id,
      nameZh: meta.nameZh,
      nameEn: meta.nameEn,
      nameDe: meta.nameDe,
      defaultYear: meta.defaultYear,
      minYear: bounds.minYear,
      maxYear: bounds.maxYear,
      cameraCenter: meta.cameraCenter,
      cameraZoom: meta.cameraZoom,
    });
  }
  if (shardIndexMeta?.presets) {
    for (const preset of shardIndexMeta.presets) {
      if (!byId.has(preset.id)) {
        byId.set(preset.id, preset);
      }
    }
  }
  return Array.from(byId.values());
}
