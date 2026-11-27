import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverBackendDatasetsFromDisk, loadBundleFromDisk } from '../src/server/dataImportService';
import {
  DEFAULT_AUTO_BUCKET_SPAN_YEARS,
  EPOCHS_CONFIG_RELATIVE_PATH,
  loadEpochsConfig,
  resolveEpochPartitions,
} from '../src/server/epochPartitioner';
import {
  compileTippecanoeOrNativePmtiles,
  VectorLayerInputSpec,
} from '../src/server/mvtPmtilesCompiler';
import { loadOrSyncLockedOsmGeometries } from '../src/server/osmLockStore';
import { packDataShards } from './pack-data';
import {
  getAllConfiguredOsmIds,
  getAllResolvedOsmTerritories,
  seedOsmGeometryCache,
} from '../src/services/osmBoundaryService';
import {
  computePolityCompileDigest,
  computeTerritoryCompileDigest,
  getPolityPhases,
  getTerritoryRegions,
  setBackendDatasetsBundle,
  setRuntimeImportedBundle,
} from '../src/shared/atlasDataLayer';
import { mergeByKey } from '../src/shared/dataValidator';
import {
  AtlasImportBundle,
  GeoJsonMultiPolygon,
  ImportedPolityRecord,
  ImportedTerritoryRecord,
} from '../src/types/history';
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
import { generateDatasetIndex } from './generate-dataset-index';

export {
  DEFAULT_AUTO_BUCKET_SPAN_YEARS,
  EPOCHS_CONFIG_RELATIVE_PATH,
  loadEpochsConfig,
  resolveEpochPartitions,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const STAGING_GEOJSONL_DIR = path.join(os.tmpdir(), 'clio-atlas-tippecanoe-staging');

/**
 * Default Cloudflare R2 public custom domain hosting `.pmtiles` archives.
 * Can be overridden at build time via `TILES_CDN_BASE_URL` or `VITE_TILES_CDN_BASE_URL`
 * (for example `TILES_CDN_BASE_URL=/tiles` for local relative paths).
 */
export const DEFAULT_TILES_CDN_BASE_URL = 'https://tiles.clioatlas.org';

export function resolveTilesPublicBaseUrl(rawOverride?: string): string {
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

/**
 * Loads and merges ALL build-time geopolitical data sources uniformly:
 * `data/datasets/*.json` (via backend discovery) + `data/imports/atlas_bundle.json`.
 */
export function loadMergedBuildDataset(baseDir = ROOT_DIR): {
  datasetIds: string[];
  datasetsBundle: AtlasImportBundle;
  importedBundle: AtlasImportBundle;
  polities: ImportedPolityRecord[];
  territories: ImportedTerritoryRecord[];
} {
  const detected = discoverBackendDatasetsFromDisk(baseDir);
  const importedBundle = loadBundleFromDisk(baseDir);
  const polities = mergeByKey(
    detected.mergedBundle.polities,
    importedBundle.polities,
    (p) => p.id,
  );
  const territories = mergeByKey(
    detected.mergedBundle.territories,
    importedBundle.territories,
    (t) => t.id,
  );

  return {
    datasetIds: detected.datasetIds,
    datasetsBundle: detected.mergedBundle,
    importedBundle,
    polities,
    territories,
  };
}

function buildLayerSpecsForEpochWindow(
  catalog: StaticGeopoliticalCatalog,
  allPolities: ImportedPolityRecord[],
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
  allPolities: ImportedPolityRecord[],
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

    const snap = buildGeopoliticalTargetSnapshot(polsAtYr, terrsAtYr, allPolities);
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
  baseDir?: string;
  outputDir?: string;
  tilesBaseUrl?: string;
  strictLock?: boolean;
  allowUpstreamFetch?: boolean;
  /** Optional injected OSM geometries for deterministic offline unit tests */
  osmGeometriesOverride?: Record<string, GeoJsonMultiPolygon>;
  /** Skip regenerating `src/shared/generatedDatasets.ts` (e.g. in temporary test directories) */
  skipDatasetIndexSync?: boolean;
  /** Skip packing `public/data/` epoch shards alongside PMTiles compilation */
  skipDataPack?: boolean;
  /** Optional public base URL override for `public/data/index.json` shard URLs */
  dataBaseUrl?: string;
}

export async function runTilesBuild(
  options: RunTilesBuildOptions = {},
): Promise<TemporalManifest> {
  const t0 = performance.now();
  const baseDir = options.baseDir ?? ROOT_DIR;
  const outputTilesDir = options.outputDir ?? path.join(baseDir, 'public', 'tiles');
  const tilesBaseUrl = resolveTilesPublicBaseUrl(options.tilesBaseUrl);

  if (!options.skipDatasetIndexSync && fs.existsSync(path.join(baseDir, 'src', 'shared'))) {
    generateDatasetIndex(baseDir);
  }

  // 1. Unified build-time merge: `data/datasets/*.json` + `data/imports/atlas_bundle.json`
  const mergedBuild = loadMergedBuildDataset(baseDir);
  const useCustomBaseDir = path.resolve(baseDir) !== path.resolve(ROOT_DIR);
  const prevBackendHydrated = !useCustomBaseDir;

  // Hydrate unified data layer cleanly so downstream resolvers see the exact merged universe
  setBackendDatasetsBundle(mergedBuild.datasetsBundle);
  setRuntimeImportedBundle(mergedBuild.importedBundle);

  try {
    const allPolities = useCustomBaseDir ? mergedBuild.polities : getPolityPhases();
    const rawTerritories = useCustomBaseDir ? mergedBuild.territories : getTerritoryRegions();

    const requiredOsmIds = getAllConfiguredOsmIds(rawTerritories);
    const adminLevelByOsmId = new Map<string, number>();
    for (const t of rawTerritories) {
      if (typeof t.adminLevel === 'number') {
        for (const oid of t.osmIds) {
          if (!adminLevelByOsmId.has(oid)) adminLevelByOsmId.set(oid, t.adminLevel);
        }
      }
    }

    let osmGeoms: Record<string, GeoJsonMultiPolygon>;
    if (options.osmGeometriesOverride) {
      osmGeoms = options.osmGeometriesOverride;
    } else {
      const lockRes = await loadOrSyncLockedOsmGeometries({
        baseDir,
        requiredIds: requiredOsmIds,
        strictLock: options.strictLock ?? false,
        allowUpstreamFetch: options.allowUpstreamFetch ?? true,
        persistUpdates: true,
        adminLevelByOsmId,
      });
      osmGeoms = lockRes.geometries;
      if (lockRes.stats.driftWarnings.length > 0) {
        console.warn(
          `[tiles:build] OSM lock drift warnings: ${lockRes.stats.driftWarnings.map((d) => d.osmId).join(', ')}`,
        );
      }
    }

    seedOsmGeometryCache(osmGeoms);

    // Resolve OSM territories strictly matching `rawTerritories`
    const resolvedAll = getAllResolvedOsmTerritories();
    const rawTerrIdSet = new Set(rawTerritories.map((t) => t.id));
    const resolvedTerritories = resolvedAll.filter((rt) => rawTerrIdSet.has(rt.id));

    const catalog = buildStaticGeopoliticalCatalog(allPolities, resolvedTerritories);
    const epochsConfig = loadEpochsConfig(baseDir);
    const epochPartitions = resolveEpochPartitions(allPolities, rawTerritories, epochsConfig);

    if (!fs.existsSync(outputTilesDir)) {
      fs.mkdirSync(outputTilesDir, { recursive: true });
    }

    // 2. Compile Global Macro Overview Archive (`Z0–Z4`, all epochs)
    const macroFileName = 'atlas_macro_z0_z4.pmtiles';
    const macroResult = compileTippecanoeOrNativePmtiles({
      archiveName: 'clio-atlas-macro-z0-z4',
      description: 'Clio Atlas All-Epoch Global Macro Spatio-Temporal Tiles (Z0-Z4)',
      minZoom: 0,
      maxZoom: 4,
      center: [23.8, 37.6, 3],
      layers: buildLayerSpecsForEpochWindow(catalog, allPolities, resolvedTerritories, 0, 4),
      outputPmtilesPath: path.join(outputTilesDir, macroFileName),
      stagingGeojsonlPath: path.join(STAGING_GEOJSONL_DIR, 'atlas_macro_z0_z4.geojsonl'),
    });

    // 3. Compile Configured + Auto-Bucketed High-Precision Detail Archives (`Z5–Z9`)
    const detailEpochs: TemporalManifestEpochSpec[] = [];
    for (const ep of epochPartitions) {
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
        outputPmtilesPath: path.join(outputTilesDir, ep.fileName),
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

    // 4. Emit Lightweight Temporal Manifest (`temporal_manifest.json`) with compiled digests
    const unboundedKeys = new Set<string>([
      ...catalog.unboundedGlazeFidsByCohort.keys(),
      ...catalog.unboundedFieldFidsByCohort.keys(),
    ]);

    const compiledTerritoryIds = resolvedTerritories
      .map((rt) => rt.id)
      .sort((a, b) => a.localeCompare(b));
    const compiledPolityIds = allPolities.map((p) => p.id).sort((a, b) => a.localeCompare(b));

    const territoryDigests: Record<string, string> = {};
    for (const r of rawTerritories) {
      if (resolvedTerritories.some((rt) => rt.id === r.id)) {
        territoryDigests[r.id] = computeTerritoryCompileDigest(r);
      }
    }
    const polityDigests: Record<string, string> = {};
    for (const p of allPolities) {
      polityDigests[p.id] = computePolityCompileDigest(p);
    }

    const manifest: TemporalManifest = {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      compiler: macroResult.compiler,
      catalogSig: catalog.catalogSig,
      compiledTerritoryIds,
      compiledPolityIds,
      territoryDigests,
      polityDigests,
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

    const manifestPath = path.join(outputTilesDir, 'temporal_manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    // 5. Pack epoch-sharded business attribute JSONs (`public/data/index.json` + `epochs/*.json`)
    if (!options.skipDataPack) {
      const dataOutDir = path.join(path.dirname(outputTilesDir), 'data');
      const packRes = packDataShards({
        baseDir,
        outputDir: dataOutDir,
        dataBaseUrl: options.dataBaseUrl,
      });
      console.log(
        `[tiles:build] Packed data shards -> ${path.relative(baseDir, packRes.indexPath)} (${(
          packRes.indexByteLength / 1024
        ).toFixed(2)} KB, ${packRes.index.epochs.length} epochs)`,
      );
    }

    const elapsedMs = Math.round(performance.now() - t0);
    console.log(
      `[tiles:build] Completed in ${elapsedMs}ms (datasets: [${mergedBuild.datasetIds.join(', ')}] + atlas_bundle, CDN prefix: ${tilesBaseUrl}): ${macroFileName} (${(
        macroResult.byteLength / 1024
      ).toFixed(1)} KB), ${detailEpochs.length} detail archives, temporal_manifest.json (${(
        fs.statSync(manifestPath).size / 1024
      ).toFixed(1)} KB, ${manifest.yearTransitions.length} intervals)`,
    );

    return manifest;
  } finally {
    if (!prevBackendHydrated || useCustomBaseDir) {
      setBackendDatasetsBundle(null);
      setRuntimeImportedBundle(null);
    }
  }
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  runTilesBuild().catch((err) => {
    console.error('[tiles:build] Fatal error:', err);
    process.exit(1);
  });
}
