import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveOsmBoundariesOnEdge } from '../src/edge/osmEdgeService';
import {
  compileTippecanoeOrNativePmtiles,
  VectorLayerInputSpec,
} from '../src/server/mvtPmtilesCompiler';
import {
  getAllConfiguredOsmIds,
  getAllResolvedOsmTerritories,
  seedOsmGeometryCache,
} from '../src/services/osmBoundaryService';
import { getPolityPhases, getTerritoryRegions } from '../src/shared/atlasDataLayer';
import { GeoJsonMultiPolygon } from '../src/types/history';
import {
  TemporalManifest,
  TemporalManifestEpochSpec,
  TemporalManifestYearInterval,
} from '../src/types/pmtilesManifest';
import {
  buildGeopoliticalTargetSnapshot,
  buildStaticGeopoliticalCatalog,
  computeBoundaryVariantKey,
  StaticGeopoliticalCatalog,
} from '../src/utils/polityTransitionEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_TILES_DIR = path.join(ROOT_DIR, 'public', 'tiles');
const STAGING_GEOJSONL_DIR = path.join(os.tmpdir(), 'clio-atlas-tippecanoe-staging');
const TMP_OSM_CACHE_FILE = path.join(
  os.tmpdir(),
  'civilization-atlas-osm-cache',
  'osm-boundaries-v1.json',
);

/**
 * Default Cloudflare R2 public custom domain hosting `.pmtiles` archives.
 * Can be overridden at build time via `TILES_CDN_BASE_URL` or `VITE_TILES_CDN_BASE_URL`
 * (for example `TILES_CDN_BASE_URL=/tiles` for local relative paths).
 */
export const DEFAULT_TILES_CDN_BASE_URL = 'https://tiles.clioatlas.org';

export function resolveTilesPublicBaseUrl(
  rawOverride?: string,
): string {
  const candidate =
    rawOverride !== undefined
      ? rawOverride
      : process.env.TILES_CDN_BASE_URL ?? process.env.VITE_TILES_CDN_BASE_URL;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  const effective = trimmed || DEFAULT_TILES_CDN_BASE_URL;
  return effective.replace(/\/+$/, '');
}

export function buildTileArtifactPublicUrl(
  fileName: string,
  rawBaseUrl?: string,
): string {
  const base = resolveTilesPublicBaseUrl(rawBaseUrl);
  const cleanFile = fileName.replace(/^\/+/, '');
  return `${base}/${cleanFile}`;
}

const EPOCH_DEFINITIONS: Array<{
  id: string;
  fileName: string;
  labelEn: string;
  labelZh: string;
  minYear: number;
  maxYear: number;
  center: [number, number, number];
}> = [
  {
    id: 'bronze',
    fileName: 'atlas_detail_bronze_z5_z9.pmtiles',
    labelEn: 'Aegean Bronze Age (Minoan & Mycenaean)',
    labelZh: '爱琴海青铜时代（米诺斯与迈锡尼）',
    minYear: -1750,
    maxYear: -1000,
    center: [24.2, 36.8, 6],
  },
  {
    id: 'classical',
    fileName: 'atlas_detail_classical_z5_z9.pmtiles',
    labelEn: 'Classical Greece & Delian League',
    labelZh: '古典希腊与提洛同盟',
    minYear: -700,
    maxYear: -200,
    center: [23.8, 37.9, 6],
  },
  {
    id: 'roman',
    fileName: 'atlas_detail_roman_z5_z9.pmtiles',
    labelEn: 'Roman Principate & Mare Nostrum',
    labelZh: '罗马元首制与地中海帝国',
    minYear: -200,
    maxYear: 350,
    center: [14.5, 41.2, 6],
  },
];

async function loadAllOsmBoundaries(): Promise<Record<string, GeoJsonMultiPolygon>> {
  const requiredIds = getAllConfiguredOsmIds();
  const initialMap = new Map<string, GeoJsonMultiPolygon>();

  if (fs.existsSync(TMP_OSM_CACHE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(TMP_OSM_CACHE_FILE, 'utf8')) as Record<
        string,
        GeoJsonMultiPolygon
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && v.type === 'MultiPolygon' && Array.isArray(v.coordinates)) {
          initialMap.set(k, v);
        }
      }
    } catch {
      // Ignore corrupt cache and re-resolve missing IDs
    }
  }

  const missing = requiredIds.filter((id) => !initialMap.has(id));
  if (missing.length > 0) {
    console.log(`[tiles:build] Fetching ${missing.length} missing OSM boundary relations...`);
    const resolved = await resolveOsmBoundariesOnEdge(requiredIds, {}, { initialCache: initialMap });
    const cacheDir = path.dirname(TMP_OSM_CACHE_FILE);
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    fs.writeFileSync(TMP_OSM_CACHE_FILE, JSON.stringify(resolved), 'utf8');
    return resolved;
  }

  const out: Record<string, GeoJsonMultiPolygon> = {};
  for (const [k, v] of initialMap.entries()) {
    out[k] = v;
  }
  return out;
}

function buildLayerSpecsForEpochWindow(
  catalog: StaticGeopoliticalCatalog,
  allPolities: ReturnType<typeof getPolityPhases>,
  allTerritories: ReturnType<typeof getAllResolvedOsmTerritories>,
  minZoom: number,
  maxZoom: number,
  epochRange?: [number, number],
): VectorLayerInputSpec[] {
  const territoryWindowById = new Map<string, [number, number]>();
  for (const t of allTerritories) {
    territoryWindowById.set(t.id, [t.validFrom, t.validTo]);
  }
  const polityWindowById = new Map<string, [number, number]>();
  for (const p of allPolities) {
    polityWindowById.set(p.id, [p.startYear, p.endYear]);
  }

  const overlapsEpoch = (from: number, to: number): boolean => {
    if (!epochRange) return true;
    return from <= epochRange[1] && to >= epochRange[0];
  };

  const fills = catalog.demarcatedFillFC.features.filter((f) => {
    const win = territoryWindowById.get(f.properties.id);
    return win ? overlapsEpoch(win[0], win[1]) : true;
  });

  const borders = catalog.demarcatedBoundaryFC.features.filter((f) => {
    const win = territoryWindowById.get(f.properties.id);
    return win ? overlapsEpoch(win[0], win[1]) : true;
  });

  const glazes = catalog.unboundedGlazeFC.features.filter((f) => {
    const pWin = polityWindowById.get(f.properties.polityId);
    return pWin ? overlapsEpoch(pWin[0], pWin[1]) : true;
  });

  const fields = catalog.unboundedFieldFC.features.filter((f) => {
    const pWin = polityWindowById.get(f.properties.polityId);
    return pWin ? overlapsEpoch(pWin[0], pWin[1]) : true;
  });

  return [
    {
      layerName: 'polity_spans',
      minZoom,
      maxZoom,
      description: 'Demarcated historical territory MultiPolygons',
      featureCollection: { type: 'FeatureCollection', features: fills as any },
    },
    {
      layerName: 'polity_borders',
      minZoom,
      maxZoom,
      description: 'Seam-dissolved continental inland national border variants',
      featureCollection: { type: 'FeatureCollection', features: borders as any },
    },
    {
      layerName: 'unbounded_glaze',
      minZoom,
      maxZoom,
      description: 'Ancient unbounded civilization core & influence glaze parcels',
      featureCollection: { type: 'FeatureCollection', features: glazes as any },
    },
    {
      layerName: 'unbounded_field',
      minZoom,
      maxZoom,
      description: 'Ancient unbounded civilization radial gradient influence shells',
      featureCollection: { type: 'FeatureCollection', features: fields as any },
    },
  ];
}

function buildPiecewiseYearTransitions(
  catalog: StaticGeopoliticalCatalog,
  allPolities: ReturnType<typeof getPolityPhases>,
  allTerritories: ReturnType<typeof getAllResolvedOsmTerritories>,
): TemporalManifestYearInterval[] {
  const cutPoints = new Set<number>();
  const addYear = (y: number) => {
    if (y === 0) return;
    cutPoints.add(y);
  };
  const nextHistYear = (y: number) => (y + 1 === 0 ? 1 : y + 1);
  const prevHistYear = (y: number) => (y - 1 === 0 ? -1 : y - 1);

  for (const p of allPolities) {
    addYear(p.startYear);
    addYear(nextHistYear(p.endYear));
  }
  for (const t of allTerritories) {
    addYear(t.validFrom);
    addYear(nextHistYear(t.validTo));
  }

  const sortedCuts = Array.from(cutPoints).sort((a, b) => a - b);
  if (sortedCuts.length < 2) return [];

  const intervals: TemporalManifestYearInterval[] = [];

  for (let i = 0; i < sortedCuts.length - 1; i++) {
    const fromYear = sortedCuts[i];
    const toYear = prevHistYear(sortedCuts[i + 1]);
    if (fromYear > toYear) continue;

    const sampleYear = fromYear;
    const polsAtYr = allPolities.filter(
      (p) => sampleYear >= p.startYear && sampleYear <= p.endYear,
    );
    const terrsAtYr = allTerritories.filter(
      (t) => sampleYear >= t.validFrom && sampleYear <= t.validTo,
    );

    if (polsAtYr.length === 0) continue;

    const snap = buildGeopoliticalTargetSnapshot(polsAtYr, terrsAtYr);
    const fills: TemporalManifestYearInterval['fills'] = [];
    const boundaries: TemporalManifestYearInterval['boundaries'] = [];

    for (const item of snap.demarcatedItems) {
      const fFid = catalog.fillFidByTerritoryId.get(item.id);
      if (fFid !== undefined) {
        fills.push({
          fid: fFid,
          id: item.id,
          alpha: item.baseFillOpacity,
          fillColor: item.fillColor,
        });
      }
      const bKey = computeBoundaryVariantKey(item.id, item.isCore, item.outerBoundary);
      if (bKey) {
        const bFid =
          catalog.boundaryFidByBKey.get(bKey) ??
          catalog.fallbackBoundaryFidByTerritoryId.get(item.id);
        if (bFid !== undefined) {
          boundaries.push({
            fid: bFid,
            alpha: 1,
            borderColor: item.borderColor,
          });
        }
      }
    }

    const unboundedCohortKey = snap.unboundedCohort?.key ?? null;
    if (fills.length === 0 && boundaries.length === 0 && !unboundedCohortKey) {
      continue;
    }

    const prev = intervals[intervals.length - 1];
    if (prev && prev.targetSig === snap.targetSig && nextHistYear(prev.toYear) === fromYear) {
      prev.toYear = toYear;
    } else {
      intervals.push({
        fromYear,
        toYear,
        targetSig: snap.targetSig,
        fills,
        boundaries,
        unboundedCohortKey,
      });
    }
  }

  return intervals;
}

export interface RunTilesBuildOptions {
  tilesBaseUrl?: string;
}

export async function runTilesBuild(
  options: RunTilesBuildOptions = {},
): Promise<TemporalManifest> {
  const t0 = performance.now();
  const tilesBaseUrl = resolveTilesPublicBaseUrl(options.tilesBaseUrl);
  const osmGeoms = await loadAllOsmBoundaries();
  seedOsmGeometryCache(osmGeoms);

  const allPolities = getPolityPhases();
  const rawTerritories = getTerritoryRegions();
  const resolvedTerritories = getAllResolvedOsmTerritories();
  const catalog = buildStaticGeopoliticalCatalog(allPolities, resolvedTerritories);

  if (!fs.existsSync(PUBLIC_TILES_DIR)) {
    fs.mkdirSync(PUBLIC_TILES_DIR, { recursive: true });
  }

  // 1. Compile Global Macro Overview Archive (`Z0–Z4`, all epochs)
  const macroFileName = 'atlas_macro_z0_z4.pmtiles';
  const macroResult = compileTippecanoeOrNativePmtiles({
    archiveName: 'clio-atlas-macro-z0-z4',
    description: 'Clio Atlas All-Epoch Global Macro Spatio-Temporal Tiles (Z0-Z4)',
    minZoom: 0,
    maxZoom: 4,
    center: [23.8, 37.6, 3],
    layers: buildLayerSpecsForEpochWindow(catalog, allPolities, resolvedTerritories, 0, 4),
    outputPmtilesPath: path.join(PUBLIC_TILES_DIR, macroFileName),
    stagingGeojsonlPath: path.join(STAGING_GEOJSONL_DIR, 'atlas_macro_z0_z4.geojsonl'),
  });

  // 2. Compile Epoch-Partitioned High-Precision Detail Archives (`Z5–Z9`)
  const detailEpochs: TemporalManifestEpochSpec[] = [];
  for (const ep of EPOCH_DEFINITIONS) {
    const epLayers = buildLayerSpecsForEpochWindow(
      catalog,
      allPolities,
      resolvedTerritories,
      5,
      9,
      [ep.minYear, ep.maxYear],
    );
    const epRes = compileTippecanoeOrNativePmtiles({
      archiveName: `clio-atlas-detail-${ep.id}-z5-z9`,
      description: `${ep.labelEn} High-Precision Seam-Dissolved Vector Tiles (Z5-Z9)`,
      minZoom: 5,
      maxZoom: 9,
      center: ep.center,
      layers: epLayers,
      outputPmtilesPath: path.join(PUBLIC_TILES_DIR, ep.fileName),
      stagingGeojsonlPath: path.join(
        STAGING_GEOJSONL_DIR,
        `atlas_detail_${ep.id}_z5_z9.geojsonl`,
      ),
    });
    detailEpochs.push({
      id: ep.id,
      url: buildTileArtifactPublicUrl(ep.fileName, tilesBaseUrl),
      labelEn: ep.labelEn,
      labelZh: ep.labelZh,
      minYear: ep.minYear,
      maxYear: ep.maxYear,
      minZoom: 5,
      maxZoom: 9,
    });
    console.log(
      `[tiles:build] ${ep.fileName} (${epRes.compiler}) -> ${(epRes.byteLength / 1024).toFixed(1)} KB`,
    );
  }

  // 3. Emit Lightweight Temporal Manifest (`temporal_manifest.json`)
  const unboundedKeys = new Set<string>([
    ...catalog.unboundedGlazeFidsByCohort.keys(),
    ...catalog.unboundedFieldFidsByCohort.keys(),
  ]);

  const manifest: TemporalManifest = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    compiler: macroResult.compiler,
    catalogSig: catalog.catalogSig,
    macroArchive: {
      id: 'macro',
      url: buildTileArtifactPublicUrl(macroFileName, tilesBaseUrl),
      minZoom: 0,
      maxZoom: 4,
    },
    detailEpochs,
    territories: rawTerritories.map((r) => {
      const resolved = resolvedTerritories.find((rt) => rt.id === r.id);
      return {
        id: r.id,
        polityId: r.polityId,
        nameZh: r.nameZh,
        nameI18n: r.nameI18n,
        validFrom: r.validFrom,
        validTo: r.validTo,
        tier: r.tier,
        approxBBox: resolved?.approxBBox ?? r.approxBBox,
      };
    }),
    fillCatalog: catalog.demarcatedFillFC.features.map((f) => {
      const rawT = rawTerritories.find((r) => r.id === f.properties.id);
      return {
        fid: f.id,
        id: f.properties.id,
        polityId: rawT?.polityId,
        nameZh: f.properties.nameZh,
        tier: f.properties.tier,
        fillColor: f.properties.fillColor,
      };
    }),
    boundaryCatalog: catalog.demarcatedBoundaryFC.features.map((b) => ({
      fid: b.id,
      bKey: b.properties.bKey,
      id: b.properties.id,
      isCore: b.properties.isCore,
      borderColor: b.properties.borderColor,
    })),
    unboundedCatalog: Array.from(unboundedKeys).map((cohortKey) => ({
      cohortKey,
      glazeFids: catalog.unboundedGlazeFidsByCohort.get(cohortKey) ?? [],
      fieldFids: catalog.unboundedFieldFidsByCohort.get(cohortKey) ?? [],
    })),
    yearTransitions: buildPiecewiseYearTransitions(catalog, allPolities, resolvedTerritories),
  };

  const manifestPath = path.join(PUBLIC_TILES_DIR, 'temporal_manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `[tiles:build] Completed in ${elapsedMs}ms (CDN prefix: ${tilesBaseUrl}): ${macroFileName} (${(
      macroResult.byteLength / 1024
    ).toFixed(1)} KB), ${detailEpochs.length} detail archives, temporal_manifest.json (${(
      fs.statSync(manifestPath).size / 1024
    ).toFixed(1)} KB, ${manifest.yearTransitions.length} intervals)`,
  );

  return manifest;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  runTilesBuild().catch((err) => {
    console.error('[tiles:build] Fatal error:', err);
    process.exit(1);
  });
}
