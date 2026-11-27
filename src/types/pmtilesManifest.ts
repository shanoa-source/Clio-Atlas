import { GeoBBox, TerritoryRegion } from './history';

export interface TemporalManifestArchiveSpec {
  id: string;
  url: string;
  minZoom: number;
  maxZoom: number;
}

export interface TemporalManifestEpochSpec extends TemporalManifestArchiveSpec {
  labelEn: string;
  labelZh: string;
  minYear: number;
  maxYear: number;
}

export interface TemporalManifestFillMeta {
  fid: number;
  id: string;
  polityId?: string;
  nameZh: string;
  tier: TerritoryRegion['tier'];
  fillColor: string;
}

export interface TemporalManifestBoundaryMeta {
  fid: number;
  bKey: string;
  id: string;
  isCore: boolean;
  borderColor: string;
}

export interface TemporalManifestUnboundedMeta {
  cohortKey: string;
  glazeFids: number[];
  fieldFids: number[];
}

export interface TemporalManifestTerritorySummary {
  id: string;
  polityId?: string;
  nameZh: string;
  nameI18n?: TerritoryRegion['nameI18n'];
  validFrom: number;
  validTo: number;
  tier: TerritoryRegion['tier'];
  approxBBox?: GeoBBox;
}

export interface TemporalManifestYearFillTarget {
  fid: number;
  id: string;
  alpha: number;
  fillColor: string;
}

export interface TemporalManifestYearBoundaryTarget {
  fid: number;
  alpha: number;
  borderColor: string;
}

export interface TemporalManifestYearInterval {
  fromYear: number;
  toYear: number;
  targetSig: string;
  fills: TemporalManifestYearFillTarget[];
  boundaries: TemporalManifestYearBoundaryTarget[];
  unboundedCohortKey: string | null;
}

export interface EpochSliceDefinition {
  id: string;
  fileName: string;
  labelEn: string;
  labelZh: string;
  minYear: number;
  maxYear: number;
  center: [number, number, number];
}

export interface EpochsConfigFile {
  schemaVersion: '1.0.0';
  /** Fixed span in years for auto-generated temporal buckets covering years outside configured epochs (default: 500) */
  autoBucketSpanYears?: number;
  epochs: EpochSliceDefinition[];
}

export interface TemporalManifest {
  schemaVersion: '1.0.0';
  generatedAt: string;
  compiler: 'tippecanoe' | 'native-mvt-pmtiles-v3';
  catalogSig: string;
  /** Sorted IDs of all territories compiled into the PMTiles archives */
  compiledTerritoryIds?: string[];
  /** Sorted IDs of all polities compiled into the PMTiles archives */
  compiledPolityIds?: string[];
  /** Per-territory render/geometry content digest (`territoryId -> fnv1aHex`) */
  territoryDigests?: Record<string, string>;
  /** Per-polity render/style content digest (`polityId -> fnv1aHex`) */
  polityDigests?: Record<string, string>;
  macroArchive: TemporalManifestArchiveSpec;
  detailEpochs: TemporalManifestEpochSpec[];
  territories: TemporalManifestTerritorySummary[];
  fillCatalog: TemporalManifestFillMeta[];
  boundaryCatalog: TemporalManifestBoundaryMeta[];
  unboundedCatalog: TemporalManifestUnboundedMeta[];
  yearTransitions: TemporalManifestYearInterval[];
}

export interface SpatialSovereigntyShare {
  polityId: string;
  polityName: string;
  representativeColor: string;
  territoryCount: number;
  coreCount: number;
  alliedCount: number;
  sharePct: number;
}

export interface SpatialDossierResponse {
  scope: 'region' | 'global';
  regionTitle: string;
  timeWindow: [number, number];
  sovereigntyBreakdown: SpatialSovereigntyShare[];
  regimeTransitionsCount: number;
  metrics: {
    territoryCount: number;
    peakDensityPerKm2: number | null;
    peakNightLightPct: number | null;
    totalAnnualVoyages: number;
    totalEstimatedDeaths: number;
    speciesCount: number;
  };
  primaryCitations: string[];
}
