import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { generateD1BuiltinSeedSql } from '../../scripts/seed-d1';
import {
  handleChatRequest,
  handleDataExportRequest,
  handleDataImportRequest,
  handleDataSchemaRequest,
  handleDataValidateRequest,
  handleOverviewConfigRequest,
  handleOverviewPreviewRequest,
  handleSpatialDossierRequest,
} from './apiHandlers';
import { createEdgeStorageAdapter } from './storage';
import {
  D1DatabaseLike,
  D1PreparedStatement,
  D1Result,
  EdgeEnv,
} from './types';

/**
 * Spec-accurate Cloudflare D1 adapter backed by real in-memory SQLite (`node:sqlite` `DatabaseSync`),
 * executing genuine SQLite B-tree composite index plans, `ON CONFLICT(id) DO UPDATE`, and atomic `batch()` transactions.
 */
function createNodeSqliteD1Adapter(sqlite: DatabaseSync): D1DatabaseLike {
  interface BoundStmt extends D1PreparedStatement {
    _sql: string;
    _params: unknown[];
  }

  const executeStatement = <T = Record<string, unknown>>(
    sql: string,
    params: unknown[],
  ): D1Result<T> => {
    const stmt = sqlite.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    const isQuery =
      trimmed.startsWith('SELECT') ||
      trimmed.startsWith('WITH') ||
      trimmed.startsWith('EXPLAIN') ||
      trimmed.startsWith('PRAGMA');
    const cleanParams = params.map((v) => (v === undefined ? null : v)) as any[];
    if (isQuery) {
      const rows = stmt.all(...cleanParams) as T[];
      return {
        results: rows,
        success: true,
        meta: { rows_read: rows.length, rows_written: 0, changes: 0 },
      };
    }
    const info = stmt.run(...cleanParams) as { changes?: number; lastInsertRowid?: number | bigint };
    return {
      results: [],
      success: true,
      meta: {
        changed_db: Number(info.changes ?? 0) > 0,
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
        rows_written: Number(info.changes ?? 0),
      },
    };
  };

  const makePrepared = (sql: string, boundParams: unknown[] = []): BoundStmt => {
    const obj: BoundStmt = {
      _sql: sql,
      _params: boundParams,
      bind(...values: unknown[]) {
        return makePrepared(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const res = executeStatement<Record<string, unknown>>(sql, boundParams);
        const row = res.results[0];
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return executeStatement<T>(sql, boundParams);
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return executeStatement<T>(sql, boundParams);
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        const res = executeStatement<Record<string, unknown>>(sql, boundParams);
        return res.results.map((r) => Object.values(r) as unknown as T);
      },
    };
    return obj;
  };

  return {
    prepare(query: string) {
      return makePrepared(query, []);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]> {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out: D1Result<T>[] = [];
        for (const s of statements) {
          const bs = s as BoundStmt;
          out.push(executeStatement<T>(bs._sql, bs._params));
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
  };
}

test('Cloudflare D1 migration SQL, composite (valid_from, valid_to) & bbox indexes, and seed-d1 generator work cleanly on real SQLite', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    const migrationPath = path.join(process.cwd(), 'migrations', '0001_initial_schema.sql');
    assert.equal(fs.existsSync(migrationPath), true, 'migrations/0001_initial_schema.sql must exist');
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    sqlite.exec(migrationSql);

    // Execute generated built-in seed SQL directly on SQLite
    const seedSql = generateD1BuiltinSeedSql(process.cwd());
    sqlite.exec(seedSql);

    const polCount = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM polities').get() as any).cnt;
    const terrCount = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM territories').get() as any).cnt;
    const routeCount = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM transport_routes').get() as any)
      .cnt;
    assert.equal(polCount, 10, 'Expected 10 seeded built-in polities');
    assert.equal(terrCount, 24, 'Expected 24 seeded built-in territories');
    assert.equal(routeCount, 12, 'Expected 12 seeded built-in transport routes');

    // Verify SQLite query planner actually uses composite temporal & bbox indexes!
    const timePlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN SELECT payload_json FROM territories WHERE valid_from <= 117 AND valid_to >= 117`,
      )
      .all() as Array<{ detail: string }>;
    assert.ok(
      timePlan.some((r) => /USING INDEX idx_territories_time/i.test(r.detail)),
      `Expected idx_territories_time index scan, got: ${JSON.stringify(timePlan)}`,
    );

    const bboxPlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN SELECT payload_json FROM population_nodes WHERE min_lon <= 25 AND max_lon >= 22 AND min_lat <= 39 AND max_lat >= 37`,
      )
      .all() as Array<{ detail: string }>;
    assert.ok(
      bboxPlan.some((r) => /USING INDEX idx_population_nodes_bbox/i.test(r.detail)),
      `Expected idx_population_nodes_bbox index scan, got: ${JSON.stringify(bboxPlan)}`,
    );

    const sourceTimePlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN SELECT payload_json FROM polities WHERE source = 'runtime' AND valid_from <= 100 AND valid_to >= 100`,
      )
      .all() as Array<{ detail: string }>;
    assert.ok(
      sourceTimePlan.some((r) => /USING INDEX idx_polities_source_time/i.test(r.detail)),
      `Expected idx_polities_source_time index scan, got: ${JSON.stringify(sourceTimePlan)}`,
    );
  } finally {
    sqlite.close();
  }
});

test('Cloudflare D1 storage adapter supports concurrent transactional row-level Upsert, SQL-indexed export, spatial-dossier, overview-preview, and AI chat', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    const d1 = createNodeSqliteD1Adapter(sqlite);
    const env: EdgeEnv = { ATLAS_DB: d1 };

    const adapter = createEdgeStorageAdapter(env);
    assert.equal(adapter.persistenceKind, 'cloudflare-d1');

    // 1. Schema catalog boots D1 idempotently with 0 runtime records while built-in datasets are indexed
    const schemaRes = await handleDataSchemaRequest(
      new Request('https://atlas.pages.dev/api/data/schema'),
      env,
    );
    assert.equal(schemaRes.status, 200);
    const schemaJson = (await schemaRes.json()) as any;
    assert.equal(schemaJson.counts.polities, 0);
    assert.equal(schemaJson.counts.territories, 0);

    // 2. Concurrent POST /api/data/import for two independent empires (Eastern Han + Kushan) ->
    // Row-level ON CONFLICT(id) DO UPDATE ensures ZERO concurrent write clobbering!
    const hanPayload = {
      schemaVersion: '1.0.0',
      polities: [
        {
          id: 'pol_d1_han',
          nameZh: '东汉帝国（洛阳）',
          nameEn: 'Eastern Han Empire (Luoyang)',
          nameDe: 'Östliche Han-Dynastie',
          eraSubtitle: '永元盛世与西域都护府',
          startYear: 25,
          endYear: 189,
          representativeColor: '#B45309',
          borderColor: '#FCD34D',
          flagId: 'imperial_athens',
          flagLabel: 'E-HAN',
          capitalName: '洛阳 (Luoyang)',
          capitalCoords: [112.454, 34.6197],
          historicalSummary: '《后汉书·郡国志》载河南尹核心礼制与太学都城。',
          sourceCitation: 'Hou Hanshu',
        },
      ],
      territories: [
        {
          id: 'terr_d1_henan_yin',
          polityId: 'pol_d1_han',
          nameZh: '河南尹核心辖区',
          validFrom: 25,
          validTo: 189,
          tier: 'metropolis',
          osmIds: ['R913110'],
          approxBBox: { minLon: 111.7, minLat: 34.1, maxLon: 113.2, maxLat: 35.1 },
        },
      ],
      populationNodes: [
        {
          id: 'pop_d1_luoyang',
          nameZh: '洛阳城坊核心区',
          center: [112.454, 34.6197],
          radiusDegLon: 0.3,
          radiusDegLat: 0.25,
          validFrom: 25,
          validTo: 189,
          densityKeyframes: [
            [25, 420],
            [100, 680],
            [189, 510],
          ],
          estimatedTotalNote: '约五十万人',
        },
      ],
      customEvents: [
        {
          id: 'evt_d1_ban_chao',
          nameZh: '班超任西域都护',
          nameI18n: { zh: '班超任西域都护', en: 'Ban Chao Appointed Protector General' },
          year: 91,
          coords: [112.454, 34.6197],
          locationNameZh: '洛阳',
          summary: '东汉重开丝绸之路北南两道。',
          sourceCitation: 'Hou Hanshu',
        },
      ],
      books: [
        {
          id: 'book_d1_hou_hanshu',
          title: '后汉书',
          author: '范晔',
          startYear: 25,
          endYear: 220,
        },
      ],
      prompts: {
        i18n: {
          en: '[D1 Prompt] Cite Han-Kushan-Roman trans-Eurasian trade benchmarks.',
          zh: '[D1 提示词] 请结合汉-贵霜-罗马欧亚商贸量化指标作答。',
        },
      },
    };

    const kushanPayload = {
      schemaVersion: '1.0.0',
      polities: [
        {
          id: 'pol_d1_kushan',
          nameZh: '贵霜帝国（犍陀罗盛期）',
          nameEn: 'Kushan Empire (Gandhara Peak)',
          nameDe: 'Kuschana-Reich',
          eraSubtitle: '迦腻色伽一世与丝路枢纽',
          startYear: 30,
          endYear: 230,
          representativeColor: '#7C3AED',
          borderColor: '#DDD6FE',
          flagId: 'strategoi_wartime',
          flagLabel: 'KUSHAN',
          capitalName: 'Peshawar (Purushapura)',
          capitalCoords: [71.5249, 34.0151],
          historicalSummary: '控制巴克特里亚至犍陀罗的欧亚陆路中转枢纽。',
          sourceCitation: 'Rabatak Inscription',
        },
      ],
      territories: [
        {
          id: 'terr_d1_gandhara',
          polityId: 'pol_d1_kushan',
          nameZh: '犍陀罗核心行省',
          validFrom: 30,
          validTo: 230,
          tier: 'metropolis',
          osmIds: ['R913220'],
          approxBBox: { minLon: 70.8, minLat: 33.4, maxLon: 72.8, maxLat: 34.7 },
        },
      ],
    };

    const [hanRes, kushanRes] = await Promise.all([
      handleDataImportRequest(
        new Request('https://atlas.pages.dev/api/data/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: 'bundle', mode: 'merge', payload: hanPayload }),
        }),
        env,
      ),
      handleDataImportRequest(
        new Request('https://atlas.pages.dev/api/data/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: 'bundle', mode: 'merge', payload: kushanPayload }),
        }),
        env,
      ),
    ]);

    assert.equal(hanRes.status, 200);
    assert.equal(kushanRes.status, 200);
    const hanJson = (await hanRes.json()) as any;
    const kushanJson = (await kushanRes.json()) as any;
    assert.equal(hanJson.persistence, 'cloudflare-d1');
    assert.equal(kushanJson.persistence, 'cloudflare-d1');

    // Both concurrent imports must survive intact without clobbering each other!
    const allRuntimeExportRes = await handleDataExportRequest(
      new Request('https://atlas.pages.dev/api/data/export?year=100'),
      env,
    );
    assert.equal(allRuntimeExportRes.status, 200);
    const allRuntimeExport = (await allRuntimeExportRes.json()) as any;
    assert.deepEqual(
      allRuntimeExport.polities.map((p: any) => p.id),
      ['pol_d1_han', 'pol_d1_kushan'],
    );
    assert.deepEqual(
      allRuntimeExport.territories.map((t: any) => t.id),
      ['terr_d1_gandhara', 'terr_d1_henan_yin'],
    );

    // 3. SQL-indexed bbox + year filter on GET /api/data/export returns ONLY Luoyang (excluding Gandhara!)
    const luoyangExportRes = await handleDataExportRequest(
      new Request(
        'https://atlas.pages.dev/api/data/export?year=100&minLon=110&maxLon=115&minLat=33&maxLat=36',
      ),
      env,
    );
    assert.equal(luoyangExportRes.status, 200);
    const luoyangExport = (await luoyangExportRes.json()) as any;
    assert.deepEqual(
      luoyangExport.polities.map((p: any) => p.id),
      ['pol_d1_han'],
    );
    assert.deepEqual(
      luoyangExport.territories.map((t: any) => t.id),
      ['terr_d1_henan_yin'],
    );
    assert.equal(luoyangExport.populationNodes.length, 1);
    assert.equal(luoyangExport.populationNodes[0].id, 'pop_d1_luoyang');

    // 4. GET /api/data/export?scope=all&year=-454&collection=polities queries built-in rows directly from D1
    const builtinExportRes = await handleDataExportRequest(
      new Request('https://atlas.pages.dev/api/data/export?scope=all&year=-454&collection=polities'),
      env,
    );
    assert.equal(builtinExportRes.status, 200);
    const builtinExport = (await builtinExportRes.json()) as any;
    assert.equal(builtinExport.polities.length, 1);
    assert.equal(builtinExport.polities[0].id, 'athenian_empire_periclean_peak');

    // 5. POST /api/data/validate against D1 rejects OSM spatiotemporal conflict against existing D1 territories
    const conflictValRes = await handleDataValidateRequest(
      new Request('https://atlas.pages.dev/api/data/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: 'bundle',
          payload: {
            schemaVersion: '1.0.0',
            territories: [
              {
                id: 'terr_conflict_luoyang',
                polityId: 'pol_d1_kushan',
                nameZh: '非法重叠洛阳',
                validFrom: 80,
                validTo: 120,
                tier: 'allied_tribute',
                osmIds: ['R913110'],
              },
            ],
          },
        }),
      }),
      env,
    );
    assert.equal(conflictValRes.status, 400);
    const conflictValJson = (await conflictValRes.json()) as any;
    assert.equal(conflictValJson.valid, false);
    assert.ok(
      conflictValJson.errors.some((e: any) => /Spatiotemporal OSM conflict.*R913110/i.test(e.message)),
    );

    // 6. POST /api/spatial-dossier uses SQL-indexed querySpatiotemporalWindow for both built-in Rome (117 CE) & runtime Han (100 CE)
    const hanDossierRes = await handleSpatialDossierRequest(
      new Request('https://atlas.pages.dev/api/spatial-dossier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentYear: 100,
          activeLayers: ['population_density'],
          language: 'zh',
          selectedRegion: {
            kind: 'bbox',
            nameZh: '洛阳河洛选区',
            bbox: { minLon: 111.5, minLat: 34.0, maxLon: 113.5, maxLat: 35.3 },
          },
        }),
      }),
      env,
    );
    assert.equal(hanDossierRes.status, 200);
    const hanDossier = (await hanDossierRes.json()) as any;
    assert.equal(hanDossier.scope, 'region');
    assert.equal(hanDossier.metrics.territoryCount, 1);
    assert.equal(hanDossier.metrics.peakDensityPerKm2, 680);
    assert.equal(hanDossier.sovereigntyBreakdown[0].polityId, 'pol_d1_han');
    assert.equal(hanDossier.sovereigntyBreakdown[0].sharePct, 100);

    const romeDossierRes = await handleSpatialDossierRequest(
      new Request('https://atlas.pages.dev/api/spatial-dossier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentYear: 117,
          activeLayers: ['population_density'],
          language: 'en',
          selectedRegion: {
            kind: 'bbox',
            nameZh: 'Italia Core',
            bbox: { minLon: 9.5, minLat: 40.5, maxLon: 14.2, maxLat: 44.6 },
          },
        }),
      }),
      env,
    );
    assert.equal(romeDossierRes.status, 200);
    const romeDossier = (await romeDossierRes.json()) as any;
    assert.ok(romeDossier.metrics.territoryCount >= 1);
    assert.equal(romeDossier.sovereigntyBreakdown[0].polityId, 'roman_flavian_trajanic_peak');

    // 7. POST /api/data/overview-preview & POST /api/chat read indexed context + D1 localized custom prompt
    const previewRes = await handleOverviewPreviewRequest(
      new Request('https://atlas.pages.dev/api/data/overview-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentYear: 91,
          activeLayers: ['population_density'],
          language: 'en',
          selectedRegion: {
            kind: 'bbox',
            nameZh: 'Luoyang Basin',
            bbox: { minLon: 111.5, minLat: 34.0, maxLon: 113.5, maxLat: 35.3 },
          },
        }),
      }),
      env,
    );
    assert.equal(previewRes.status, 200);
    const previewJson = (await previewRes.json()) as any;
    assert.equal(
      previewJson.customSystemPrompt,
      '[D1 Prompt] Cite Han-Kushan-Roman trans-Eurasian trade benchmarks.',
    );
    assert.match(previewJson.structuredContext, /Ban Chao Appointed Protector General/);
    assert.match(previewJson.structuredContext, /后汉书/);

    let capturedInstruction = '';
    let capturedPromptText = '';
    const chatRes = await handleChatRequest(
      new Request('https://atlas.pages.dev/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Summarize Luoyang in 91 CE.',
          language: 'en',
          mapState: {
            currentYear: 91,
            activeLayers: ['population_density'],
            selectedRegion: {
              kind: 'bbox',
              nameZh: 'Luoyang Basin',
              bbox: { minLon: 111.5, minLat: 34.0, maxLon: 113.5, maxLat: 35.3 },
            },
          },
        }),
      }),
      { ...env, GEMINI_API_KEY: 'test-d1-key' },
      undefined,
      {
        generateReplyFn: async ({ systemInstruction, contents }) => {
          capturedInstruction = systemInstruction;
          capturedPromptText = contents[0].parts[0].text;
          return 'Luoyang reached ~650 pers./km² under Eastern Han in 91 CE.';
        },
      },
    );
    assert.equal(chatRes.status, 200);
    assert.match(capturedInstruction, /Han-Kushan-Roman trans-Eurasian/);
    assert.match(capturedPromptText, /Eastern Han Empire \(Luoyang\)/);
    assert.match(capturedPromptText, /Ban Chao Appointed Protector General/);

    // 8. GET /api/overview-config?includeDatasets=0 omits static datasetsBundle while keeping runtime overrides
    const leanCfgRes = await handleOverviewConfigRequest(
      new Request('https://atlas.pages.dev/api/overview-config?lang=en&includeDatasets=0'),
      env,
    );
    assert.equal(leanCfgRes.status, 200);
    const leanCfg = (await leanCfgRes.json()) as any;
    assert.equal('datasetsBundle' in leanCfg, false, 'includeDatasets=0 must omit static datasetsBundle');
    assert.equal(leanCfg.bundle.polities.length, 2);
  } finally {
    sqlite.close();
  }
});
