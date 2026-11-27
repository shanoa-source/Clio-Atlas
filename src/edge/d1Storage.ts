import { getBackendDetectedDatasetSummary } from '../shared/atlasDataLayer';
import {
  AtlasRawStoreSnapshot,
  BUNDLE_COLLECTION_KEYS,
  BundleCollectionKey,
  generateDeterministicBookId,
  generateDeterministicEventId,
  ImportedDataQueryFilter,
  ImportExecutionResult,
  ImportMode,
  ImportTarget,
  validateImportPayload,
} from '../shared/dataValidator';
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
  OverlayLayerId,
  SpaceMission,
  SystemPromptConfig,
} from '../types/history';
import {
  computeCustomEventBBox,
  computeMortalityCatastropheBBox,
  computeNightLightNodeBBox,
  computePolityBBox,
  computePopulationNodeBBox,
  computeRouteBBox,
  D1_SCHEMA_STATEMENTS,
} from './d1Schema';
import { BUNDLED_ATLAS_SCHEMA, BUNDLED_IMPORT_TEMPLATES } from './staticData';
import {
  AtlasStorageAdapter,
  D1DatabaseLike,
  D1PreparedStatement,
  EdgeEnv,
  SpatiotemporalWindowQuery,
  SpatiotemporalWindowResult,
} from './types';

const initializedDatabases = new WeakMap<D1DatabaseLike, Promise<void>>();
const MAX_D1_BATCH_STATEMENTS = 80;

const COLLECTION_TABLE_MAP: Record<BundleCollectionKey, string> = {
  polities: 'polities',
  territories: 'territories',
  populationNodes: 'population_nodes',
  nightLightNodes: 'night_light_nodes',
  transportRoutes: 'transport_routes',
  speciesDiscoveries: 'species_discoveries',
  mortalityCatastrophes: 'mortality_catastrophes',
  spaceMissions: 'space_missions',
  books: 'books',
  customEvents: 'custom_events',
};

const TABLES_WITH_BBOX = new Set<BundleCollectionKey>([
  'polities',
  'territories',
  'populationNodes',
  'nightLightNodes',
  'transportRoutes',
  'speciesDiscoveries',
  'mortalityCatastrophes',
  'customEvents',
]);

const TABLES_WITH_NULLABLE_TIME = new Set<BundleCollectionKey>(['books', 'customEvents']);

const LAYER_TO_COLLECTIONS: Record<OverlayLayerId, BundleCollectionKey[]> = {
  population_density: ['populationNodes'],
  night_lights: ['nightLightNodes'],
  transport_routes: ['transportRoutes'],
  species_discovery: ['speciesDiscoveries'],
  mortality_catastrophe: ['mortalityCatastrophes'],
  space_race: ['spaceMissions'],
};

function parseRowsJson<T>(rows: Array<{ payload_json?: unknown }> | undefined): T[] {
  if (!Array.isArray(rows)) return [];
  const out: T[] = [];
  for (const row of rows) {
    if (typeof row?.payload_json !== 'string') continue;
    try {
      out.push(JSON.parse(row.payload_json) as T);
    } catch {
      // Skip malformed row gracefully
    }
  }
  return out;
}

function normalizeBookYears(b: BookListItem): [number | null, number | null] {
  const numericYear =
    typeof b.year === 'number' && Number.isFinite(b.year) ? Math.round(b.year) : null;
  const vf =
    typeof b.startYear === 'number' && Number.isFinite(b.startYear)
      ? Math.round(b.startYear)
      : numericYear;
  const vt =
    typeof b.endYear === 'number' && Number.isFinite(b.endYear)
      ? Math.round(b.endYear)
      : numericYear ?? vf;
  if (vf !== null && vt !== null) {
    return [Math.min(vf, vt), Math.max(vf, vt)];
  }
  return [vf, vt];
}

function normalizeEventYears(ev: CustomHistoricalEvent): [number | null, number | null] {
  const yr = typeof ev.year === 'number' && Number.isFinite(ev.year) ? Math.round(ev.year) : null;
  const vf =
    typeof ev.startYear === 'number' && Number.isFinite(ev.startYear)
      ? Math.round(ev.startYear)
      : yr;
  const vt =
    typeof ev.endYear === 'number' && Number.isFinite(ev.endYear)
      ? Math.round(ev.endYear)
      : yr ?? vf;
  if (vf !== null && vt !== null) {
    return [Math.min(vf, vt), Math.max(vf, vt)];
  }
  return [vf, vt];
}

function buildUpsertStatementsForBundle(
  db: D1DatabaseLike,
  bundle: Partial<AtlasImportBundle>,
  source: 'builtin' | 'runtime',
  nowIso: string,
): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [];
  // When seeding 'builtin', never overwrite an operator's 'runtime' hot-reload row with the same ID
  const builtinGuard = (table: string) =>
    source === 'builtin' ? ` WHERE ${table}.source = 'builtin'` : '';

  for (const p of bundle.polities ?? []) {
    const bb = computePolityBBox(p);
    stmts.push(
      db
        .prepare(
          `INSERT INTO polities (id, source, polity_group_id, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             polity_group_id = excluded.polity_group_id,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('polities')}`,
        )
        .bind(
          p.id,
          source,
          p.polityGroupId ?? null,
          p.startYear,
          p.endYear,
          bb.minLon,
          bb.maxLon,
          bb.minLat,
          bb.maxLat,
          JSON.stringify(p),
          nowIso,
        ),
    );
  }

  for (const t of bundle.territories ?? []) {
    const bb = t.approxBBox;
    stmts.push(
      db
        .prepare(
          `INSERT INTO territories (id, source, polity_id, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, tier, sovereignty_priority, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             polity_id = excluded.polity_id,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             tier = excluded.tier,
             sovereignty_priority = excluded.sovereignty_priority,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('territories')}`,
        )
        .bind(
          t.id,
          source,
          t.polityId,
          t.validFrom,
          t.validTo,
          bb?.minLon ?? null,
          bb?.maxLon ?? null,
          bb?.minLat ?? null,
          bb?.maxLat ?? null,
          t.tier,
          t.sovereigntyPriority ?? 0,
          JSON.stringify(t),
          nowIso,
        ),
    );
  }

  for (const n of bundle.populationNodes ?? []) {
    const bb = computePopulationNodeBBox(n);
    stmts.push(
      db
        .prepare(
          `INSERT INTO population_nodes (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('population_nodes')}`,
        )
        .bind(
          n.id,
          source,
          n.validFrom,
          n.validTo,
          bb.minLon,
          bb.maxLon,
          bb.minLat,
          bb.maxLat,
          JSON.stringify(n),
          nowIso,
        ),
    );
  }

  for (const nl of bundle.nightLightNodes ?? []) {
    const bb = computeNightLightNodeBBox(nl);
    stmts.push(
      db
        .prepare(
          `INSERT INTO night_light_nodes (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('night_light_nodes')}`,
        )
        .bind(
          nl.id,
          source,
          nl.validFrom,
          nl.validTo,
          bb.minLon,
          bb.maxLon,
          bb.minLat,
          bb.maxLat,
          JSON.stringify(nl),
          nowIso,
        ),
    );
  }

  for (const r of bundle.transportRoutes ?? []) {
    const bb = computeRouteBBox(r);
    stmts.push(
      db
        .prepare(
          `INSERT INTO transport_routes (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('transport_routes')}`,
        )
        .bind(
          r.id,
          source,
          r.openedYear,
          r.closedYear,
          bb.minLon,
          bb.maxLon,
          bb.minLat,
          bb.maxLat,
          JSON.stringify(r),
          nowIso,
        ),
    );
  }

  for (const sp of bundle.speciesDiscoveries ?? []) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO species_discoveries (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('species_discoveries')}`,
        )
        .bind(
          sp.id,
          source,
          sp.discoveryYear,
          sp.discoveryYear,
          sp.coords[0],
          sp.coords[0],
          sp.coords[1],
          sp.coords[1],
          JSON.stringify(sp),
          nowIso,
        ),
    );
  }

  for (const cat of bundle.mortalityCatastrophes ?? []) {
    const bb = computeMortalityCatastropheBBox(cat);
    stmts.push(
      db
        .prepare(
          `INSERT INTO mortality_catastrophes (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('mortality_catastrophes')}`,
        )
        .bind(
          cat.id,
          source,
          cat.startYear,
          cat.endYear,
          bb.minLon,
          bb.maxLon,
          bb.minLat,
          bb.maxLat,
          JSON.stringify(cat),
          nowIso,
        ),
    );
  }

  for (const sm of bundle.spaceMissions ?? []) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO space_missions (id, source, valid_from, valid_to, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('space_missions')}`,
        )
        .bind(sm.id, source, sm.launchYear, sm.arrivalYear, JSON.stringify(sm), nowIso),
    );
  }

  for (const ev of bundle.customEvents ?? []) {
    const id = ev.id || generateDeterministicEventId(ev);
    const [vf, vt] = normalizeEventYears(ev);
    const bb = computeCustomEventBBox(ev);
    const normalizedEv: CustomHistoricalEvent = { ...ev, id };
    stmts.push(
      db
        .prepare(
          `INSERT INTO custom_events (id, source, valid_from, valid_to, min_lon, max_lon, min_lat, max_lat, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             min_lon = excluded.min_lon,
             max_lon = excluded.max_lon,
             min_lat = excluded.min_lat,
             max_lat = excluded.max_lat,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('custom_events')}`,
        )
        .bind(
          id,
          source,
          vf,
          vt,
          bb?.minLon ?? null,
          bb?.maxLon ?? null,
          bb?.minLat ?? null,
          bb?.maxLat ?? null,
          JSON.stringify(normalizedEv),
          nowIso,
        ),
    );
  }

  for (const b of bundle.books ?? []) {
    const id = b.id || generateDeterministicBookId(b);
    const [vf, vt] = normalizeBookYears(b);
    const normalizedBook: BookListItem = { ...b, id };
    stmts.push(
      db
        .prepare(
          `INSERT INTO books (id, source, valid_from, valid_to, payload_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             valid_from = excluded.valid_from,
             valid_to = excluded.valid_to,
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at${builtinGuard('books')}`,
        )
        .bind(id, source, vf, vt, JSON.stringify(normalizedBook), nowIso),
    );
  }

  return stmts;
}

async function runBatchedStatements(
  db: D1DatabaseLike,
  stmts: D1PreparedStatement[],
): Promise<void> {
  if (stmts.length === 0) return;
  if (stmts.length <= MAX_D1_BATCH_STATEMENTS) {
    await db.batch(stmts);
    return;
  }
  for (let i = 0; i < stmts.length; i += MAX_D1_BATCH_STATEMENTS) {
    await db.batch(stmts.slice(i, i + MAX_D1_BATCH_STATEMENTS));
  }
}

function buildBuiltinSeedSignature(detected: {
  datasetIds: string[];
  mergedBundle: AtlasImportBundle;
}): string {
  const b = detected.mergedBundle;
  return [
    detected.datasetIds.join(','),
    b.polities.length,
    b.territories.length,
    b.populationNodes.length,
    b.nightLightNodes.length,
    b.transportRoutes.length,
    b.speciesDiscoveries.length,
    b.mortalityCatastrophes.length,
    b.spaceMissions.length,
    b.customEvents.length,
    b.books.length,
  ].join(':');
}

function ensureD1Initialized(db: D1DatabaseLike): Promise<void> {
  const existing = initializedDatabases.get(db);
  if (existing) return existing;

  const initPromise = (async () => {
    await db.batch(D1_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));

    const detected = getBackendDetectedDatasetSummary();
    const expectedSig = buildBuiltinSeedSignature(detected);
    const metaRow = await db
      .prepare(`SELECT value FROM atlas_meta WHERE key = ?`)
      .bind('builtin_seed_sig')
      .first<{ value?: string }>();

    if (metaRow?.value !== expectedSig) {
      const nowIso = new Date().toISOString();
      const seedStmts = buildUpsertStatementsForBundle(db, detected.mergedBundle, 'builtin', nowIso);
      seedStmts.push(
        db
          .prepare(
            `INSERT INTO atlas_meta (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind('builtin_seed_sig', expectedSig, nowIso),
      );
      await runBatchedStatements(db, seedStmts);
    }
  })().catch((err) => {
    initializedDatabases.delete(db);
    throw err;
  });

  initializedDatabases.set(db, initPromise);
  return initPromise;
}

export function resetD1InitCacheForTests(db?: D1DatabaseLike): void {
  if (db) {
    initializedDatabases.delete(db);
  }
}

function buildCollectionWhereClause(
  collection: BundleCollectionKey,
  options: {
    sourceFilter?: 'runtime' | 'all';
    startYear?: number;
    endYear?: number;
    bbox?: GeoBBox;
    bboxPadDeg?: number;
    territoryId?: string;
  },
): { sqlWhere: string; bindings: unknown[] } {
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (options.sourceFilter === 'runtime') {
    clauses.push(`source = ?`);
    bindings.push('runtime');
  }

  if (collection === 'territories' && options.territoryId) {
    clauses.push(`id = ?`);
    bindings.push(options.territoryId);
  }

  if (options.startYear !== undefined || options.endYear !== undefined) {
    const lo = options.startYear ?? -999999;
    const hi = options.endYear ?? 999999;
    if (TABLES_WITH_NULLABLE_TIME.has(collection)) {
      clauses.push(`(valid_from IS NULL OR (valid_from <= ? AND valid_to >= ?))`);
      bindings.push(hi, lo);
    } else {
      clauses.push(`valid_from <= ? AND valid_to >= ?`);
      bindings.push(hi, lo);
    }
  }

  if (
    options.bbox &&
    TABLES_WITH_BBOX.has(collection) &&
    !(collection === 'territories' && options.territoryId)
  ) {
    const pad = options.bboxPadDeg ?? 0;
    const minLon = options.bbox.minLon - pad;
    const maxLon = options.bbox.maxLon + pad;
    const minLat = options.bbox.minLat - pad;
    const maxLat = options.bbox.maxLat + pad;

    if (collection === 'customEvents') {
      clauses.push(
        `(min_lon IS NULL OR (max_lon >= ? AND min_lon <= ? AND max_lat >= ? AND min_lat <= ?))`,
      );
      bindings.push(minLon, maxLon, minLat, maxLat);
    } else if (collection === 'territories') {
      clauses.push(
        `(min_lon IS NOT NULL AND max_lon >= ? AND min_lon <= ? AND max_lat >= ? AND min_lat <= ?)`,
      );
      bindings.push(minLon, maxLon, minLat, maxLat);
    } else {
      clauses.push(`(max_lon >= ? AND min_lon <= ? AND max_lat >= ? AND min_lat <= ?)`);
      bindings.push(minLon, maxLon, minLat, maxLat);
    }
  }

  return {
    sqlWhere: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '',
    bindings,
  };
}

function hydratePromptRows(
  rows: Array<{ lang: string; prompt_text: string }> | undefined,
  fallbackPrompt: string,
): { promptsJson: SystemPromptConfig; promptTxt: string } {
  const promptsJson: SystemPromptConfig = {};
  let promptTxt = fallbackPrompt;
  for (const row of rows ?? []) {
    if (!row || typeof row.prompt_text !== 'string' || !row.prompt_text.trim()) continue;
    const text = row.prompt_text.trim();
    if (row.lang === 'txt') {
      promptTxt = text;
    } else if (row.lang === 'default') {
      promptsJson.systemPrompt = text;
    } else if (row.lang === 'zh' || row.lang === 'en' || row.lang === 'de') {
      promptsJson.i18n = { ...(promptsJson.i18n || {}), [row.lang]: text };
    }
  }
  return { promptsJson, promptTxt };
}

function buildPromptUpsertStatements(
  db: D1DatabaseLike,
  prompts: SystemPromptConfig | undefined,
  nowIso: string,
): D1PreparedStatement[] {
  if (!prompts) return [];
  const stmts: D1PreparedStatement[] = [];
  const pushRow = (langKey: string, text: string | undefined) => {
    if (typeof text !== 'string' || !text.trim()) return;
    stmts.push(
      db
        .prepare(
          `INSERT INTO prompts (lang, prompt_text, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(lang) DO UPDATE SET prompt_text = excluded.prompt_text, updated_at = excluded.updated_at`,
        )
        .bind(langKey, text.trim(), nowIso),
    );
  };
  pushRow('default', prompts.systemPrompt);
  if (prompts.i18n) {
    pushRow('zh', prompts.i18n.zh);
    pushRow('en', prompts.i18n.en);
    pushRow('de', prompts.i18n.de);
  }
  return stmts;
}

function resolvePromptForLanguage(
  prompts: SystemPromptConfig,
  fallbackEnvPrompt: string,
  language: 'zh' | 'en' | 'de',
): string {
  const byLang = prompts.i18n?.[language];
  if (typeof byLang === 'string' && byLang.trim()) return byLang.trim();
  if (typeof prompts.systemPrompt === 'string' && prompts.systemPrompt.trim()) {
    return prompts.systemPrompt.trim();
  }
  return fallbackEnvPrompt;
}

/**
 * Cloudflare D1 (Edge SQLite) primary `AtlasStorageAdapter`:
 * - Composite `(valid_from, valid_to)` and `(min_lon, max_lon, min_lat, max_lat)` SQL index queries
 *   for `/api/spatial-dossier`, `/api/data/export`, `/api/data/overview-preview`, and `/api/chat`.
 * - Transactional `db.batch()` row-level `ON CONFLICT(id) DO UPDATE` upserts for `/api/data/import`,
 *   eliminating KV whole-blob overwrite races and the 25 MiB single-value cap.
 */
export function createD1StorageAdapter(
  db: D1DatabaseLike,
  env: EdgeEnv = {},
): AtlasStorageAdapter {
  const fallbackPrompt =
    typeof env.CUSTOM_SYSTEM_PROMPT === 'string' ? env.CUSTOM_SYSTEM_PROMPT.trim() : '';

  async function queryRuntimeCounts(): Promise<Record<BundleCollectionKey, number>> {
    await ensureD1Initialized(db);
    const stmts = BUNDLE_COLLECTION_KEYS.map((k) =>
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${COLLECTION_TABLE_MAP[k]} WHERE source = ?`)
        .bind('runtime'),
    );
    const results = await db.batch<{ cnt?: number }>(stmts);
    const counts = {} as Record<BundleCollectionKey, number>;
    BUNDLE_COLLECTION_KEYS.forEach((k, idx) => {
      counts[k] = Number(results[idx]?.results?.[0]?.cnt ?? 0);
    });
    return counts;
  }

  async function readPromptsStore(): Promise<{
    promptsJson: SystemPromptConfig;
    promptTxt: string;
  }> {
    const res = await db
      .prepare(`SELECT lang, prompt_text FROM prompts`)
      .all<{ lang: string; prompt_text: string }>();
    return hydratePromptRows(res.results, fallbackPrompt);
  }

  async function getSnapshot(): Promise<AtlasRawStoreSnapshot> {
    await ensureD1Initialized(db);
    const stmts: D1PreparedStatement[] = [
      ...BUNDLE_COLLECTION_KEYS.map((k) =>
        db
          .prepare(`SELECT payload_json FROM ${COLLECTION_TABLE_MAP[k]} WHERE source = ? ORDER BY id`)
          .bind('runtime'),
      ),
      db.prepare(`SELECT lang, prompt_text FROM prompts`),
    ];
    const results = await db.batch<any>(stmts);

    const polities = parseRowsJson<ImportedPolityRecord>(results[0]?.results);
    const territories = parseRowsJson<ImportedTerritoryRecord>(results[1]?.results);
    const populationNodes = parseRowsJson<ImportedPopulationNodeRecord>(results[2]?.results);
    const nightLightNodes = parseRowsJson<ImportedNightLightNodeRecord>(results[3]?.results);
    const transportRoutes = parseRowsJson<ImportedTransportRouteRecord>(results[4]?.results);
    const speciesDiscoveries = parseRowsJson<ImportedSpeciesDiscoveryRecord>(results[5]?.results);
    const mortalityCatastrophes = parseRowsJson<ImportedMortalityCatastropheRecord>(
      results[6]?.results,
    );
    const spaceMissions = parseRowsJson<SpaceMission>(results[7]?.results);
    const books = parseRowsJson<BookListItem>(results[8]?.results);
    const customEvents = parseRowsJson<CustomHistoricalEvent>(results[9]?.results);

    const { promptsJson, promptTxt } = hydratePromptRows(
      results[10]?.results as Array<{ lang: string; prompt_text: string }> | undefined,
      fallbackPrompt,
    );

    return {
      bundle: {
        schemaVersion: '1.0.0',
        prompts: promptsJson,
        polities,
        territories,
        populationNodes,
        nightLightNodes,
        transportRoutes,
        speciesDiscoveries,
        mortalityCatastrophes,
        spaceMissions,
        books,
        customEvents,
      },
      books,
      customEvents,
      promptsJson,
      promptTxt,
    };
  }

  async function getValidationReferenceContext(sourceScope: 'all' | 'builtin' = 'all'): Promise<{
    existingPolities: ImportedPolityRecord[];
    existingTerritories: ImportedTerritoryRecord[];
  }> {
    await ensureD1Initialized(db);
    const whereClause = sourceScope === 'builtin' ? ` WHERE source = 'builtin'` : '';
    const [polRes, terrRes] = await db.batch<{ payload_json: string }>([
      db.prepare(`SELECT payload_json FROM polities${whereClause}`),
      db.prepare(`SELECT payload_json FROM territories${whereClause}`),
    ]);
    return {
      existingPolities: parseRowsJson<ImportedPolityRecord>(polRes?.results),
      existingTerritories: parseRowsJson<ImportedTerritoryRecord>(terrRes?.results),
    };
  }

  async function queryExport(
    filter: ImportedDataQueryFilter & { scope?: 'runtime' | 'all' } = {},
  ): Promise<Partial<AtlasImportBundle> & { schemaVersion: '1.0.0' }> {
    await ensureD1Initialized(db);
    const sourceFilter: 'runtime' | 'all' = filter.scope === 'all' ? 'all' : 'runtime';

    const requestedCollections: BundleCollectionKey[] = filter.collection
      ? [filter.collection]
      : filter.layer && LAYER_TO_COLLECTIONS[filter.layer]
        ? LAYER_TO_COLLECTIONS[filter.layer]
        : [...BUNDLE_COLLECTION_KEYS];

    const startYear = filter.year !== undefined ? filter.year : filter.startYear;
    const endYear = filter.year !== undefined ? filter.year : filter.endYear;

    const stmts = requestedCollections.map((col) => {
      const { sqlWhere, bindings } = buildCollectionWhereClause(col, {
        sourceFilter,
        startYear,
        endYear,
        bbox: filter.bbox,
      });
      return db
        .prepare(`SELECT payload_json FROM ${COLLECTION_TABLE_MAP[col]}${sqlWhere} ORDER BY id`)
        .bind(...bindings);
    });

    const results = await db.batch<{ payload_json: string }>(stmts);
    const out: Record<string, unknown> = { schemaVersion: '1.0.0' };
    requestedCollections.forEach((col, idx) => {
      out[col] = parseRowsJson(results[idx]?.results);
    });

    return out as Partial<AtlasImportBundle> & { schemaVersion: '1.0.0' };
  }

  async function querySpatiotemporalWindow(
    params: SpatiotemporalWindowQuery,
  ): Promise<SpatiotemporalWindowResult> {
    await ensureD1Initialized(db);
    const lo = Math.min(params.startYear, params.endYear);
    const hi = Math.max(params.startYear, params.endYear);
    const language = params.language ?? 'zh';
    const bboxPadDeg = params.bbox ? 0.5 : 0;

    // Indexed SQL queries across all spatiotemporal tables in a single D1 batch round-trip
    const terrQuery = buildCollectionWhereClause('territories', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
      territoryId: params.territoryId,
    });
    const popQuery = buildCollectionWhereClause('populationNodes', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const nightQuery = buildCollectionWhereClause('nightLightNodes', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const routeQuery = buildCollectionWhereClause('transportRoutes', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const speciesQuery = buildCollectionWhereClause('speciesDiscoveries', {
      sourceFilter: 'all',
      startYear: lo - 22,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const catQuery = buildCollectionWhereClause('mortalityCatastrophes', {
      sourceFilter: 'all',
      startYear: lo - 8,
      endYear: hi + 3,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const missionQuery = buildCollectionWhereClause('spaceMissions', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
    });
    const eventQuery = buildCollectionWhereClause('customEvents', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
      bbox: params.bbox,
      bboxPadDeg,
    });
    const bookQuery = buildCollectionWhereClause('books', {
      sourceFilter: 'all',
      startYear: lo,
      endYear: hi,
    });

    const batchRes = await db.batch<any>([
      // 0. Active polities overlapping window (time-indexed)
      db
        .prepare(`SELECT payload_json FROM polities WHERE valid_from <= ? AND valid_to >= ? ORDER BY id`)
        .bind(hi, lo),
      // 1. Matched territories (time + bbox / id indexed)
      db
        .prepare(`SELECT payload_json FROM territories${terrQuery.sqlWhere} ORDER BY sovereignty_priority ASC, id ASC`)
        .bind(...terrQuery.bindings),
      // 2. Population nodes
      db
        .prepare(`SELECT payload_json FROM population_nodes${popQuery.sqlWhere} ORDER BY id`)
        .bind(...popQuery.bindings),
      // 3. Night-light nodes
      db
        .prepare(`SELECT payload_json FROM night_light_nodes${nightQuery.sqlWhere} ORDER BY id`)
        .bind(...nightQuery.bindings),
      // 4. Transport routes
      db
        .prepare(`SELECT payload_json FROM transport_routes${routeQuery.sqlWhere} ORDER BY id`)
        .bind(...routeQuery.bindings),
      // 5. Species discoveries
      db
        .prepare(`SELECT payload_json FROM species_discoveries${speciesQuery.sqlWhere} ORDER BY id`)
        .bind(...speciesQuery.bindings),
      // 6. Mortality catastrophes
      db
        .prepare(`SELECT payload_json FROM mortality_catastrophes${catQuery.sqlWhere} ORDER BY id`)
        .bind(...catQuery.bindings),
      // 7. Space missions
      db
        .prepare(`SELECT payload_json FROM space_missions${missionQuery.sqlWhere} ORDER BY id`)
        .bind(...missionQuery.bindings),
      // 8. Custom historical events
      db
        .prepare(`SELECT payload_json FROM custom_events${eventQuery.sqlWhere} ORDER BY id`)
        .bind(...eventQuery.bindings),
      // 9. Books
      db
        .prepare(`SELECT payload_json FROM books${bookQuery.sqlWhere} ORDER BY id`)
        .bind(...bookQuery.bindings),
      // 10. Prompts
      db.prepare(`SELECT lang, prompt_text FROM prompts`),
    ]);

    const polities = parseRowsJson<ImportedPolityRecord>(batchRes[0]?.results);
    const territories = parseRowsJson<ImportedTerritoryRecord>(batchRes[1]?.results);
    const populationNodes = parseRowsJson<ImportedPopulationNodeRecord>(batchRes[2]?.results);
    const nightLightNodes = parseRowsJson<ImportedNightLightNodeRecord>(batchRes[3]?.results);
    const transportRoutes = parseRowsJson<ImportedTransportRouteRecord>(batchRes[4]?.results);
    const speciesDiscoveries = parseRowsJson<ImportedSpeciesDiscoveryRecord>(batchRes[5]?.results);
    const mortalityCatastrophes = parseRowsJson<ImportedMortalityCatastropheRecord>(
      batchRes[6]?.results,
    );
    const spaceMissions = parseRowsJson<SpaceMission>(batchRes[7]?.results);
    const customEvents = parseRowsJson<CustomHistoricalEvent>(batchRes[8]?.results);
    const books = parseRowsJson<BookListItem>(batchRes[9]?.results);

    // Fetch ancestor polity rows referenced by matched territories (for polityGroupId lineage resolution)
    const loadedPolityIds = new Set(polities.map((p) => p.id));
    const missingPolityIds = Array.from(
      new Set(
        territories
          .map((t) => t.polityId)
          .filter((pid): pid is string => Boolean(pid) && !loadedPolityIds.has(pid)),
      ),
    );
    if (missingPolityIds.length > 0) {
      const placeholders = missingPolityIds.map(() => '?').join(', ');
      const extraPolRes = await db
        .prepare(`SELECT payload_json FROM polities WHERE id IN (${placeholders})`)
        .bind(...missingPolityIds)
        .all<{ payload_json: string }>();
      for (const extraPol of parseRowsJson<ImportedPolityRecord>(extraPolRes.results)) {
        if (!loadedPolityIds.has(extraPol.id)) {
          loadedPolityIds.add(extraPol.id);
          polities.push(extraPol);
        }
      }
    }

    const { promptsJson, promptTxt } = hydratePromptRows(
      batchRes[10]?.results as Array<{ lang: string; prompt_text: string }> | undefined,
      fallbackPrompt,
    );
    const customSystemPrompt = resolvePromptForLanguage(promptsJson, promptTxt, language);

    return {
      universe: {
        schemaVersion: '1.0.0',
        polities,
        territories,
        populationNodes,
        nightLightNodes,
        transportRoutes,
        speciesDiscoveries,
        mortalityCatastrophes,
        spaceMissions,
        books,
        customEvents,
      },
      books,
      customEvents,
      customSystemPrompt,
      querySource: 'cloudflare-d1',
    };
  }

  async function commitImport(params: {
    payload: unknown;
    target: ImportTarget;
    mode: ImportMode;
    dryRun: boolean;
  }): Promise<ImportExecutionResult> {
    await ensureD1Initialized(db);
    const { payload, target, mode, dryRun } = params;

    let validationOptions = {};
    if (target === 'bundle') {
      const refCtx = await getValidationReferenceContext(mode === 'replace' ? 'builtin' : 'all');
      validationOptions = {
        existingPolities: refCtx.existingPolities,
        existingTerritories: refCtx.existingTerritories,
      };
    }

    const validation = validateImportPayload(payload, target, validationOptions);
    if (!validation.valid) {
      return {
        ok: false,
        dryRun,
        target,
        mode,
        counts: validation.counts,
        errors: validation.errors,
        persistence: 'cloudflare-d1',
      };
    }

    if (dryRun) {
      const existingCounts = await queryRuntimeCounts();
      const updatedCounts = { ...existingCounts };
      if (target === 'bundle') {
        for (const k of BUNDLE_COLLECTION_KEYS) {
          updatedCounts[k] =
            mode === 'replace'
              ? validation.counts[k]
              : existingCounts[k] + validation.counts[k];
        }
      } else if (target === 'books') {
        updatedCounts.books =
          mode === 'replace'
            ? validation.counts.books
            : existingCounts.books + validation.counts.books;
      } else if (target === 'events') {
        updatedCounts.customEvents =
          mode === 'replace'
            ? validation.counts.customEvents
            : existingCounts.customEvents + validation.counts.customEvents;
      }
      return {
        ok: true,
        dryRun: true,
        target,
        mode,
        counts: updatedCounts,
        errors: [],
        persistence: 'cloudflare-d1',
      };
    }

    // Build atomic transactional statement batch (D1 `batch()` executes inside a single SQLite transaction!)
    const nowIso = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];

    if (target === 'bundle') {
      if (mode === 'replace') {
        for (const col of BUNDLE_COLLECTION_KEYS) {
          stmts.push(
            db
              .prepare(`DELETE FROM ${COLLECTION_TABLE_MAP[col]} WHERE source = ?`)
              .bind('runtime'),
          );
        }
      }
      stmts.push(...buildUpsertStatementsForBundle(db, validation.normalized, 'runtime', nowIso));
      if (validation.normalized.prompts) {
        if (mode === 'replace') {
          stmts.push(db.prepare(`DELETE FROM prompts WHERE lang != 'txt'`));
        }
        stmts.push(...buildPromptUpsertStatements(db, validation.normalized.prompts, nowIso));
      }
    } else if (target === 'books') {
      if (mode === 'replace') {
        stmts.push(db.prepare(`DELETE FROM books WHERE source = ?`).bind('runtime'));
      }
      stmts.push(
        ...buildUpsertStatementsForBundle(db, { books: validation.normalized.books }, 'runtime', nowIso),
      );
    } else if (target === 'events') {
      if (mode === 'replace') {
        stmts.push(db.prepare(`DELETE FROM custom_events WHERE source = ?`).bind('runtime'));
      }
      stmts.push(
        ...buildUpsertStatementsForBundle(
          db,
          { customEvents: validation.normalized.customEvents },
          'runtime',
          nowIso,
        ),
      );
    } else if (target === 'prompts') {
      if (mode === 'replace') {
        stmts.push(db.prepare(`DELETE FROM prompts WHERE lang != 'txt'`));
      }
      stmts.push(...buildPromptUpsertStatements(db, validation.normalized.prompts, nowIso));
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
    }

    const updatedCounts = await queryRuntimeCounts();
    return {
      ok: true,
      dryRun: false,
      target,
      mode,
      counts: updatedCounts,
      errors: [],
      persistence: 'cloudflare-d1',
    };
  }

  async function getSchemaCatalog() {
    const counts = await queryRuntimeCounts();
    return {
      schemaVersion: '1.0.0' as const,
      schema: BUNDLED_ATLAS_SCHEMA,
      templates: BUNDLED_IMPORT_TEMPLATES,
      counts,
    };
  }

  async function getDetectedDatasets() {
    return getBackendDetectedDatasetSummary();
  }

  // Retain unused helper warning safety
  void readPromptsStore;

  return {
    persistenceKind: 'cloudflare-d1',
    getSnapshot,
    getDetectedDatasets,
    queryExport,
    querySpatiotemporalWindow,
    getValidationReferenceContext: () => getValidationReferenceContext('all'),
    commitImport,
    getSchemaCatalog,
  };
}
