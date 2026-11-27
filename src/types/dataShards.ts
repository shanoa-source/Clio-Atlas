import {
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
} from './history';

export interface DataShardPresetMeta {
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

export interface DataShardCollectionCounts {
  polities: number;
  territories: number;
  populationNodes: number;
  nightLightNodes: number;
  transportRoutes: number;
  speciesDiscoveries: number;
  mortalityCatastrophes: number;
  spaceMissions: number;
  customEvents: number;
  books: number;
}

export interface DataEpochShardMeta {
  id: string;
  /** Public URL (CDN or relative `/data/epochs/<id>.json`) */
  url: string;
  /** Relative path under `public/data/` (e.g. `epochs/classical.json`) */
  fileName: string;
  labelEn: string;
  labelZh: string;
  minYear: number;
  maxYear: number;
  /** Deterministic SHA-256 content digest prefix (12 hex chars) for cache busting & integrity */
  hash: string;
  byteLength: number;
  /** Spatial bounding envelope covering all geocoded records in this epoch shard */
  bbox: GeoBBox | null;
  counts: DataShardCollectionCounts;
}

/**
 * Compact global bootstrap index (`public/data/index.json`, strictly < 10 KB).
 * Loaded eagerly on app boot so the timeline, presets, and shard router work immediately
 * without bundling any civilization dataset JSON into the frontend JS chunk.
 */
export interface DataShardIndex {
  schemaVersion: '1.0.0';
  generatedAt: string;
  dataBaseUrl: string;
  globalBounds: { minYear: number; maxYear: number };
  presets: DataShardPresetMeta[];
  epochs: DataEpochShardMeta[];
  globalCounts: DataShardCollectionCounts;
  contentHash: string;
}

/**
 * Lazy-loaded per-epoch business attribute shard (`public/data/epochs/<epoch_id>.json`).
 */
export interface DataEpochShardPayload {
  schemaVersion: '1.0.0';
  epochId: string;
  labelEn: string;
  labelZh: string;
  minYear: number;
  maxYear: number;
  hash: string;
  bbox: GeoBBox | null;
  polities: ImportedPolityRecord[];
  territories: ImportedTerritoryRecord[];
  populationNodes: ImportedPopulationNodeRecord[];
  nightLightNodes: ImportedNightLightNodeRecord[];
  transportRoutes: ImportedTransportRouteRecord[];
  speciesDiscoveries: ImportedSpeciesDiscoveryRecord[];
  mortalityCatastrophes: ImportedMortalityCatastropheRecord[];
  spaceMissions: SpaceMission[];
  customEvents: CustomHistoricalEvent[];
  books: BookListItem[];
}
