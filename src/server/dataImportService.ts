import fs from 'node:fs';
import path from 'node:path';
import {
  applyImportMutationToSnapshot,
  AtlasRawStoreSnapshot,
  BUNDLE_COLLECTION_KEYS,
  BundleCollectionKey,
  computeBundleCounts,
  createEmptyAtlasBundle,
  filterSnapshotData,
  generateDeterministicBookId,
  generateDeterministicEventId,
  ImportExecutionResult,
  ImportedDataQueryFilter,
  ImportMode,
  ImportTarget,
  isPlainObject,
  mergeByKey,
  validateImportPayload,
  ValidateImportOptions,
  ValidationIssue,
  ValidationResult,
} from '../shared/dataValidator';
import {
  AtlasImportBundle,
  BookListItem,
  CustomHistoricalEvent,
  SystemPromptConfig,
} from '../types/history';

export {
  BUNDLE_COLLECTION_KEYS,
  computeBundleCounts,
  createEmptyAtlasBundle,
  mergeByKey,
  validateImportPayload,
};

export type {
  BundleCollectionKey,
  ImportedDataQueryFilter,
  ImportExecutionResult,
  ImportMode,
  ImportTarget,
  ValidationIssue,
  ValidationResult,
};

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function safeReadTextFile(filePath: string): string {
  try {
    if (!fs.existsSync(filePath)) return '';
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return '';
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return '';
  }
}

export function loadDiskSnapshot(baseDir: string): AtlasRawStoreSnapshot {
  const bundle = loadBundleFromDisk(baseDir);

  let books: BookListItem[] = [];
  const booksPath = path.join(baseDir, 'data', 'booklists', 'books.json');
  const rawBooks = safeReadTextFile(booksPath);
  if (rawBooks) {
    try {
      const parsed = JSON.parse(rawBooks);
      if (Array.isArray(parsed)) books = parsed;
    } catch {
      books = [];
    }
  }

  let customEvents: CustomHistoricalEvent[] = [];
  const eventsPath = path.join(baseDir, 'data', 'events', 'custom_events.json');
  const rawEvents = safeReadTextFile(eventsPath);
  if (rawEvents) {
    try {
      const parsed = JSON.parse(rawEvents);
      if (Array.isArray(parsed)) customEvents = parsed;
    } catch {
      customEvents = [];
    }
  }

  let promptsJson: SystemPromptConfig = {};
  const promptsJsonPath = path.join(baseDir, 'data', 'prompts', 'system_prompt.json');
  const rawPromptsJson = safeReadTextFile(promptsJsonPath);
  if (rawPromptsJson) {
    try {
      const parsed = JSON.parse(rawPromptsJson);
      if (isPlainObject(parsed)) promptsJson = parsed as SystemPromptConfig;
    } catch {
      promptsJson = {};
    }
  }

  const promptTxt = safeReadTextFile(path.join(baseDir, 'data', 'prompts', 'system_prompt.txt'));

  return {
    bundle,
    books,
    customEvents,
    promptsJson,
    promptTxt,
  };
}

export const DATASET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export interface DatasetFileMetadata {
  id: string;
  nameZh: string;
  nameEn: string;
  nameDe: string;
  defaultYear: number;
  cameraCenter: [number, number];
  cameraZoom: number;
}

export function loadDatasetFileFromDisk(
  baseDir: string,
  datasetId: string,
): { exists: boolean; bundle: AtlasImportBundle; datasetMeta?: Partial<DatasetFileMetadata> } {
  const dsPath = path.join(baseDir, 'data', 'datasets', `${datasetId}.json`);
  if (!fs.existsSync(dsPath)) {
    return { exists: false, bundle: createEmptyAtlasBundle() };
  }
  try {
    const raw = fs.readFileSync(dsPath, 'utf8').trim();
    if (!raw) return { exists: true, bundle: createEmptyAtlasBundle() };
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return { exists: true, bundle: createEmptyAtlasBundle() };
    const datasetMeta = isPlainObject(parsed.datasetMeta)
      ? (parsed.datasetMeta as Partial<DatasetFileMetadata>)
      : undefined;
    const candidate = { ...parsed };
    delete candidate.datasetMeta;
    const res = validateImportPayload(candidate, 'bundle', {
      allowMissingPolityId: true,
      skipForeignKeyCheck: true,
    });
    return { exists: true, bundle: res.normalized, datasetMeta };
  } catch {
    return { exists: true, bundle: createEmptyAtlasBundle() };
  }
}

function buildEffectiveDatasetMeta(
  datasetId: string,
  bundle: AtlasImportBundle,
  existingMeta?: Partial<DatasetFileMetadata>,
  incomingMeta?: Partial<DatasetFileMetadata>,
): DatasetFileMetadata {
  const mergedMeta = { ...(existingMeta ?? {}), ...(incomingMeta ?? {}) };
  const firstPol = bundle.polities[0];
  const fallbackNameZh = firstPol?.nameZh || datasetId;
  const fallbackNameEn = firstPol?.nameEn || datasetId;
  const fallbackNameDe = firstPol?.nameDe || fallbackNameEn;
  const fallbackYear = firstPol?.startYear ?? bundle.territories[0]?.validFrom ?? 1;
  const fallbackCenter: [number, number] =
    firstPol?.capitalCoords ??
    (bundle.territories[0]?.approxBBox
      ? [
          +(
            (bundle.territories[0].approxBBox.minLon + bundle.territories[0].approxBBox.maxLon) *
            0.5
          ).toFixed(2),
          +(
            (bundle.territories[0].approxBBox.minLat + bundle.territories[0].approxBBox.maxLat) *
            0.5
          ).toFixed(2),
        ]
      : [23.8, 37.6]);

  return {
    id: datasetId,
    nameZh:
      typeof mergedMeta.nameZh === 'string' && mergedMeta.nameZh.trim()
        ? mergedMeta.nameZh.trim()
        : fallbackNameZh,
    nameEn:
      typeof mergedMeta.nameEn === 'string' && mergedMeta.nameEn.trim()
        ? mergedMeta.nameEn.trim()
        : fallbackNameEn,
    nameDe:
      typeof mergedMeta.nameDe === 'string' && mergedMeta.nameDe.trim()
        ? mergedMeta.nameDe.trim()
        : fallbackNameDe,
    defaultYear:
      typeof mergedMeta.defaultYear === 'number' &&
      Number.isInteger(mergedMeta.defaultYear) &&
      mergedMeta.defaultYear !== 0
        ? mergedMeta.defaultYear
        : fallbackYear,
    cameraCenter:
      Array.isArray(mergedMeta.cameraCenter) &&
      mergedMeta.cameraCenter.length === 2 &&
      typeof mergedMeta.cameraCenter[0] === 'number' &&
      typeof mergedMeta.cameraCenter[1] === 'number'
        ? [mergedMeta.cameraCenter[0], mergedMeta.cameraCenter[1]]
        : fallbackCenter,
    cameraZoom:
      typeof mergedMeta.cameraZoom === 'number' && Number.isFinite(mergedMeta.cameraZoom)
        ? mergedMeta.cameraZoom
        : 4.0,
  };
}

export function loadBundleFromDisk(baseDir: string): AtlasImportBundle {
  const bundlePath = path.join(baseDir, 'data', 'imports', 'atlas_bundle.json');
  if (!fs.existsSync(bundlePath)) {
    return createEmptyAtlasBundle();
  }
  try {
    const raw = fs.readFileSync(bundlePath, 'utf8').trim();
    if (!raw) return createEmptyAtlasBundle();
    const parsed = JSON.parse(raw);
    const detected = discoverBackendDatasetsFromDisk(baseDir);
    const res = validateImportPayload(parsed, 'bundle', {
      existingPolities: detected.mergedBundle.polities,
      existingTerritories: detected.mergedBundle.territories,
    });
    return res.normalized;
  } catch {
    return createEmptyAtlasBundle();
  }
}

/**
 * Validates and imports structured JSON data into `data/imports/atlas_bundle.json`,
 * `data/datasets/<datasetId>.json`, `data/events/custom_events.json`,
 * `data/booklists/books.json`, or `data/prompts/system_prompt.json`.
 */
export function importDataToDisk(params: {
  baseDir: string;
  payload: unknown;
  target?: ImportTarget;
  mode?: ImportMode;
  dryRun?: boolean;
  datasetId?: string;
  datasetMeta?: Partial<DatasetFileMetadata>;
}): ImportExecutionResult {
  const {
    baseDir,
    payload,
    target = 'bundle',
    mode = 'merge',
    dryRun = false,
    datasetId,
    datasetMeta,
  } = params;

  if (datasetId !== undefined) {
    if (target !== 'bundle') {
      return {
        ok: false,
        dryRun,
        target,
        mode,
        errors: [
          {
            path: 'datasetId',
            message: '--dataset <id> can only be used with target="bundle".',
          },
        ],
        counts: computeBundleCounts(createEmptyAtlasBundle()),
        persistence: 'node-disk',
      };
    }
    if (!DATASET_ID_RE.test(datasetId)) {
      return {
        ok: false,
        dryRun,
        target,
        mode,
        errors: [
          {
            path: 'datasetId',
            message: `Invalid dataset id "${datasetId}"; expected 1-64 alphanumeric/underscore/hyphen characters.`,
          },
        ],
        counts: computeBundleCounts(createEmptyAtlasBundle()),
        persistence: 'node-disk',
      };
    }

    const currentDs = loadDatasetFileFromDisk(baseDir, datasetId);
    const otherDatasets = discoverBackendDatasetsFromDisk(baseDir, { excludeDatasetId: datasetId });
    const liveBundle = loadBundleFromDisk(baseDir);

    const validationOptions: ValidateImportOptions = {
      existingPolities: mergeByKey(
        otherDatasets.mergedBundle.polities,
        mergeByKey(
          liveBundle.polities,
          mode === 'merge' ? currentDs.bundle.polities : [],
          (p) => p.id,
        ),
        (p) => p.id,
      ),
      existingTerritories: mergeByKey(
        otherDatasets.mergedBundle.territories,
        mergeByKey(
          liveBundle.territories,
          mode === 'merge' ? currentDs.bundle.territories : [],
          (t) => t.id,
        ),
        (t) => t.id,
      ),
    };

    const validation = validateImportPayload(payload, 'bundle', validationOptions);
    if (!validation.valid) {
      return {
        ok: false,
        dryRun,
        target,
        mode,
        errors: validation.errors,
        counts: validation.counts,
        persistence: 'node-disk',
      };
    }

    const current = mode === 'merge' ? currentDs.bundle : createEmptyAtlasBundle();
    const inc = validation.normalized;
    const mergedBundle: AtlasImportBundle =
      mode === 'replace'
        ? inc
        : {
            schemaVersion: '1.0.0',
            polities: mergeByKey(current.polities, inc.polities, (x) => x.id),
            territories: mergeByKey(current.territories, inc.territories, (x) => x.id),
            populationNodes: mergeByKey(current.populationNodes, inc.populationNodes, (x) => x.id),
            nightLightNodes: mergeByKey(current.nightLightNodes, inc.nightLightNodes, (x) => x.id),
            transportRoutes: mergeByKey(current.transportRoutes, inc.transportRoutes, (x) => x.id),
            speciesDiscoveries: mergeByKey(
              current.speciesDiscoveries,
              inc.speciesDiscoveries,
              (x) => x.id,
            ),
            mortalityCatastrophes: mergeByKey(
              current.mortalityCatastrophes,
              inc.mortalityCatastrophes,
              (x) => x.id,
            ),
            spaceMissions: mergeByKey(current.spaceMissions, inc.spaceMissions, (x) => x.id),
            books: mergeByKey(
              current.books,
              inc.books,
              (b) => b.id || generateDeterministicBookId(b),
            ),
            customEvents: mergeByKey(
              current.customEvents,
              inc.customEvents,
              (ev) => ev.id || generateDeterministicEventId(ev),
            ),
          };

    const effectiveMeta = buildEffectiveDatasetMeta(
      datasetId,
      mergedBundle,
      currentDs.datasetMeta,
      datasetMeta,
    );
    const writtenRel = `data/datasets/${datasetId}.json`;
    const filePayload = {
      schemaVersion: '1.0.0' as const,
      datasetMeta: effectiveMeta,
      polities: mergedBundle.polities,
      territories: mergedBundle.territories,
      populationNodes: mergedBundle.populationNodes,
      nightLightNodes: mergedBundle.nightLightNodes,
      transportRoutes: mergedBundle.transportRoutes,
      speciesDiscoveries: mergedBundle.speciesDiscoveries,
      mortalityCatastrophes: mergedBundle.mortalityCatastrophes,
      spaceMissions: mergedBundle.spaceMissions,
      books: mergedBundle.books,
      customEvents: mergedBundle.customEvents,
    };

    if (!dryRun) {
      atomicWriteJson(path.join(baseDir, writtenRel), filePayload);
    }

    return {
      ok: true,
      dryRun,
      target,
      mode,
      errors: [],
      counts: computeBundleCounts(mergedBundle),
      writtenFile: writtenRel,
      persistence: 'node-disk',
    };
  }

  const snapshot = loadDiskSnapshot(baseDir);
  const existingDatasetsBundle = discoverBackendDatasetsFromDisk(baseDir).mergedBundle;
  const { result, nextSnapshot } = applyImportMutationToSnapshot({
    snapshot,
    payload,
    target,
    mode,
    dryRun,
    existingDatasetsBundle,
  });

  if (!result.ok) {
    return result;
  }

  if (!dryRun) {
    if (target === 'books') {
      atomicWriteJson(path.join(baseDir, 'data', 'booklists', 'books.json'), nextSnapshot.books);
    } else if (target === 'events') {
      atomicWriteJson(
        path.join(baseDir, 'data', 'events', 'custom_events.json'),
        nextSnapshot.customEvents,
      );
    } else if (target === 'prompts') {
      atomicWriteJson(
        path.join(baseDir, 'data', 'prompts', 'system_prompt.json'),
        nextSnapshot.promptsJson,
      );
    } else {
      atomicWriteJson(
        path.join(baseDir, 'data', 'imports', 'atlas_bundle.json'),
        nextSnapshot.bundle,
      );
    }
  }

  return {
    ...result,
    persistence: 'node-disk',
  };
}

/**
 * Loads all imported data (`atlas_bundle.json` + standalone `books.json` + `custom_events.json`)
 * and applies optional temporal, spatial (`bbox`), layer, or collection filters.
 */
export function queryImportedData(
  baseDir: string,
  filter: ImportedDataQueryFilter = {},
): AtlasImportBundle {
  const snapshot = loadDiskSnapshot(baseDir);
  return filterSnapshotData(snapshot, filter);
}

export function getDataSchemaCatalog(
  rootSchemaDir: string,
  dataBaseDir = rootSchemaDir,
): {
  schemaVersion: '1.0.0';
  schema: Record<string, unknown>;
  templates: Record<string, unknown>;
  counts: Record<BundleCollectionKey, number>;
} {
  const schemaPath = path.join(rootSchemaDir, 'data', 'schemas', 'atlas_import_bundle.schema.json');
  const templatesPath = path.join(rootSchemaDir, 'data', 'schemas', 'import_templates.json');

  let schema: Record<string, unknown> = {};
  let templates: Record<string, unknown> = {};

  if (fs.existsSync(schemaPath)) {
    schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  }
  if (fs.existsSync(templatesPath)) {
    templates = JSON.parse(fs.readFileSync(templatesPath, 'utf8'));
  }

  const merged = queryImportedData(dataBaseDir);
  return {
    schemaVersion: '1.0.0',
    schema,
    templates,
    counts: computeBundleCounts(merged),
  };
}

/**
 * Automatically detects and merges all historical dataset JSON bundles under `data/datasets/*.json`
 * on the backend filesystem (excluding solar_system.json celestial definitions), so dropping a new
 * dataset file into `data/datasets/` makes it immediately available to the unified frontend.
 */
export function discoverBackendDatasetsFromDisk(
  baseDir: string,
  options: { excludeDatasetId?: string } = {},
): {
  datasetIds: string[];
  mergedBundle: AtlasImportBundle;
} {
  const datasetsDir = path.join(baseDir, 'data', 'datasets');
  const merged = createEmptyAtlasBundle();
  const datasetIds: string[] = [];

  if (!fs.existsSync(datasetsDir)) {
    return { datasetIds, mergedBundle: merged };
  }

  const entries = fs
    .readdirSync(datasetsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  for (const fileName of entries) {
    const fullPath = path.join(datasetsDir, fileName);
    const rawText = safeReadTextFile(fullPath);
    if (!rawText) continue;
    try {
      const parsed = JSON.parse(rawText);
      if (!isPlainObject(parsed)) continue;
      // Skip non-polity celestial definition files such as solar_system.json
      if (Array.isArray(parsed.bodies) && !Array.isArray(parsed.polities)) {
        continue;
      }
      const meta = isPlainObject(parsed.datasetMeta) ? parsed.datasetMeta : null;
      const fileSlug = fileName.replace(/\.json$/i, '');
      const datasetId =
        typeof meta?.id === 'string' && meta.id.trim()
          ? meta.id.trim()
          : fileSlug;

      if (
        options.excludeDatasetId &&
        (datasetId === options.excludeDatasetId || fileSlug === options.excludeDatasetId)
      ) {
        continue;
      }

      const candidatePayload = { ...parsed };
      delete candidatePayload.datasetMeta;

      const validated = validateImportPayload(candidatePayload, 'bundle', {
        existingPolities: merged.polities,
        existingTerritories: merged.territories,
      });
      if (!validated.valid) continue;
      const norm = validated.normalized;
      datasetIds.push(datasetId);

      merged.polities = mergeByKey(merged.polities, norm.polities, (item) => item.id);
      merged.territories = mergeByKey(merged.territories, norm.territories, (item) => item.id);
      merged.populationNodes = mergeByKey(
        merged.populationNodes,
        norm.populationNodes,
        (item) => item.id,
      );
      merged.nightLightNodes = mergeByKey(
        merged.nightLightNodes,
        norm.nightLightNodes,
        (item) => item.id,
      );
      merged.transportRoutes = mergeByKey(
        merged.transportRoutes,
        norm.transportRoutes,
        (item) => item.id,
      );
      merged.speciesDiscoveries = mergeByKey(
        merged.speciesDiscoveries,
        norm.speciesDiscoveries,
        (item) => item.id,
      );
      merged.mortalityCatastrophes = mergeByKey(
        merged.mortalityCatastrophes,
        norm.mortalityCatastrophes,
        (item) => item.id,
      );
      merged.spaceMissions = mergeByKey(
        merged.spaceMissions,
        norm.spaceMissions,
        (item) => item.id,
      );
      merged.books = mergeByKey(
        merged.books,
        norm.books,
        (b) => b.id || generateDeterministicBookId(b),
      );
      merged.customEvents = mergeByKey(
        merged.customEvents,
        norm.customEvents,
        (ev) => ev.id || generateDeterministicEventId(ev),
      );
    } catch {
      // Ignore malformed dataset files without crashing server startup
    }
  }

  return {
    datasetIds,
    mergedBundle: merged,
  };
}
