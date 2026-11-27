import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { runImportCli } from '../../scripts/import-data';
import { migrateLegacyDatasetPolityIds } from '../../scripts/migrate-territory-polity-ids';
import { createApiApp } from '../../server';
import { createEmptyAtlasBundle } from './dataImportService';
import {
  createAnsiStyler,
  formatValidationErrorReport,
  parseAndCleanImportJson,
  prepareLocalImportPlan,
} from './localImportPipeline';

function createMemoryIo(inputText = '') {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let outBuf = '';
  let errBuf = '';
  stdout.on('data', (chunk) => {
    outBuf += chunk.toString('utf8');
  });
  stderr.on('data', (chunk) => {
    errBuf += chunk.toString('utf8');
  });
  if (inputText.length > 0) {
    stdin.end(inputText);
  } else {
    stdin.end();
  }
  return {
    stdin,
    stdout,
    stderr,
    getStdout: () => outBuf,
    getStderr: () => errBuf,
  };
}

test('parseAndCleanImportJson strips BOM & datasetMeta, normalizes valid hex/OSM/ISO casing, and pinpoints JSON syntax line/column', () => {
  const rawWithBom = `\uFEFF${JSON.stringify(
    {
      datasetMeta: { id: 'sample_ds', labelZh: '测试包' },
      schemaVersion: '1.0.0',
      polities: [
        {
          id: '  pol_rhodes  ',
          nameZh: ' 罗德岛海事共和国 ',
          nameEn: ' Rhodian Maritime Republic ',
          startYear: -304,
          endYear: -164,
          representativeColor: '#1d4ed8',
          borderColor: '#60a5fa',
          flagId: 'delian_alliance',
          capitalName: ' Rhodes ',
          capitalCoords: [28.2278, 36.4457],
        },
      ],
      territories: [
        {
          id: ' terr_rhodes_island ',
          polityId: 'pol_rhodes',
          nameZh: '罗德本岛',
          validFrom: -304,
          validTo: -164,
          tier: 'metropolis',
          countryCode: 'gr',
          osmIds: ['r1921144'],
        },
      ],
    },
    null,
    2,
  )}`;

  const cleaned = parseAndCleanImportJson(rawWithBom, 'bundle');
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.normalizationStats.strippedBom, true);
  assert.equal(cleaned.normalizationStats.strippedDatasetMeta, true);
  assert.equal(cleaned.normalizationStats.uppercasedHexColors, 2);
  assert.equal(cleaned.normalizationStats.uppercasedOsmIds, 1);
  assert.equal(cleaned.normalizationStats.uppercasedCountryCodes, 1);

  const payload = cleaned.cleanedPayload as any;
  assert.equal('datasetMeta' in payload, false);
  assert.equal(payload.polities[0].id, 'pol_rhodes');
  assert.equal(payload.polities[0].representativeColor, '#1D4ED8');
  assert.equal(payload.territories[0].osmIds[0], 'R1921144');
  assert.equal(payload.territories[0].countryCode, 'GR');

  // Malformed JSON reports line & column
  const brokenJson = '{\n  "schemaVersion": "1.0.0",\n  "polities": [\n    { "id": "broken", }\n  ]\n}';
  const brokenRes = parseAndCleanImportJson(brokenJson, 'bundle');
  assert.equal(brokenRes.ok, false);
  assert.ok(brokenRes.syntaxError);
  assert.equal(typeof brokenRes.syntaxError.line, 'number');
});

test('Zero-tolerance validation immediately rejects Year 0, handwritten polygon coordinates, and illegal RGB colors with human-readable diagnostics', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-dirty-reject-'));
  try {
    const dirtyJsonPath = path.join(tempDir, 'dirty_input.json');
    const dirtyPayload = {
      schemaVersion: '1.0.0',
      polities: [
        {
          id: 'pol_augustus_zero',
          nameZh: '奥古斯都政权（错误零年与RGB测试）',
          nameEn: 'Augustan Principate Dirty Test',
          startYear: -27,
          endYear: 0, // Prohibited Year 0!
          representativeColor: 'rgb(180, 20, 20)', // Prohibited RGB function!
          borderColor: '#FFF', // Prohibited 3-char shorthand!
          flagId: 'imperial_athens',
          capitalName: 'Roma',
          capitalCoords: [12.4964, 41.9028],
        },
      ],
      territories: [
        {
          id: 'terr_dirty_poly',
          polityId: 'pol_augustus_zero',
          nameZh: '违规手写坐标辖区',
          validFrom: 0, // Prohibited Year 0!
          validTo: 14,
          tier: 'metropolis',
          osmIds: ['R41485'],
          coordinates: [
            [
              [12.1, 41.5],
              [12.8, 41.5],
              [12.8, 42.1],
              [12.1, 41.5],
            ],
          ], // Prohibited handwritten polygon!
        },
      ],
      populationNodes: [
        {
          id: 'pop_zero_kf',
          nameZh: '零年关键帧节点',
          center: [12.5, 41.9],
          radiusDegLon: 0.2,
          radiusDegLat: 0.2,
          validFrom: -10,
          validTo: 10,
          densityKeyframes: [[0, 350]], // Prohibited Year 0 in keyframe!
        },
      ],
    };

    fs.writeFileSync(dirtyJsonPath, JSON.stringify(dirtyPayload, null, 2), 'utf8');

    const planRes = prepareLocalImportPlan({
      baseDir: tempDir,
      cleanedPayload: dirtyPayload,
      target: 'bundle',
      mode: 'merge',
    });
    assert.equal(planRes.ok, false);
    const categories = planRes.issues.map((i) => i.categoryZh);
    assert.ok(categories.includes('纪年错误 · 禁止公元0年'));
    assert.ok(categories.includes('RGB/十六进制色彩非法'));
    assert.ok(categories.includes('几何契约违规 · 严禁手写坐标'));

    const reportText = formatValidationErrorReport(
      dirtyJsonPath,
      planRes.issues,
      createAnsiStyler(false),
    );
    assert.match(reportText, /polities\[0\]\.endYear/);
    assert.match(reportText, /polities\[0\]\.representativeColor/);
    assert.match(reportText, /rgb\(180, 20, 20\)/);
    assert.match(reportText, /territories\[0\]/);
    assert.match(reportText, /populationNodes\[0\]\.densityKeyframes\[0\]\[0\]/);

    // CLI execution must exit with code 1 and refuse to touch data/imports/atlas_bundle.json
    const io = createMemoryIo('\n');
    const exitCode = await runImportCli(
      [dirtyJsonPath, '--base-dir', tempDir, '--no-color'],
      { stdin: io.stdin, stdout: io.stdout, stderr: io.stderr },
    );
    assert.equal(exitCode, 1);
    assert.match(io.getStderr(), /数据契约校验未通过/);
    assert.equal(
      fs.existsSync(path.join(tempDir, 'data', 'imports', 'atlas_bundle.json')),
      false,
      'Dirty input must never create or modify atlas_bundle.json',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Interactive CLI previews polities/territories counts, supports Enter confirmation vs n cancel, and performs idempotent ID Upsert into atlas_bundle.json', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cli-upsert-'));
  try {
    const batch1Path = path.join(tempDir, 'batch1.json');
    const batch2Path = path.join(tempDir, 'batch2.json');

    const batch1 = {
      schemaVersion: '1.0.0',
      polities: [
        {
          id: 'pol_pergamon',
          nameZh: '帕加马阿塔罗斯王国',
          nameEn: 'Attalid Kingdom of Pergamon',
          startYear: -282,
          endYear: -133,
          representativeColor: '#7c3aed',
          borderColor: '#c4b5fd',
          flagId: 'delian_alliance',
          capitalName: 'Pergamon',
          capitalCoords: [27.1842, 39.1325],
        },
      ],
      territories: [
        {
          id: 'terr_mysia_pergamon',
          polityId: 'pol_pergamon',
          nameZh: '密细亚帕加马核心区',
          validFrom: -282,
          validTo: -133,
          tier: 'metropolis',
          osmIds: ['R223474'],
        },
        {
          id: 'terr_lydia_sardis',
          polityId: 'pol_pergamon',
          nameZh: '吕底亚萨迪斯行省',
          validFrom: -188,
          validTo: -133,
          tier: 'allied_tribute',
          osmIds: ['R223475'],
        },
      ],
    };
    fs.writeFileSync(batch1Path, JSON.stringify(batch1, null, 2), 'utf8');

    // 1. User types "n\n" at prompt -> aborts cleanly without writing
    const cancelIo = createMemoryIo('n\n');
    const cancelCode = await runImportCli(
      [batch1Path, '--base-dir', tempDir, '--no-color'],
      { stdin: cancelIo.stdin, stdout: cancelIo.stdout, stderr: cancelIo.stderr },
    );
    assert.equal(cancelCode, 0);
    assert.match(cancelIo.getStdout(), /已取消导入操作/);
    assert.equal(
      fs.existsSync(path.join(tempDir, 'data', 'imports', 'atlas_bundle.json')),
      false,
    );

    // 2. User presses Enter ("\n") -> confirms and writes batch 1 (+1 polity, +2 territories)
    const confirmIo = createMemoryIo('\n');
    const confirmCode = await runImportCli(
      [batch1Path, '--base-dir', tempDir, '--no-color'],
      { stdin: confirmIo.stdin, stdout: confirmIo.stdout, stderr: confirmIo.stderr },
    );
    assert.equal(confirmCode, 0);
    assert.match(confirmIo.getStdout(), /新增 \+3/);
    assert.match(confirmIo.getStdout(), /合入成功/);

    const bundleAfter1 = JSON.parse(
      fs.readFileSync(path.join(tempDir, 'data', 'imports', 'atlas_bundle.json'), 'utf8'),
    );
    assert.equal(bundleAfter1.polities.length, 1);
    assert.equal(bundleAfter1.polities[0].representativeColor, '#7C3AED');
    assert.equal(bundleAfter1.territories.length, 2);

    // 3. Batch 2 updates pol_pergamon (~1 updated), keeps terr_mysia_pergamon identical (=1 unchanged), and adds terr_aeolis (+1 inserted)
    const batch2 = {
      schemaVersion: '1.0.0',
      polities: [
        {
          ...batch1.polities[0],
          eraSubtitle: '阿帕米亚和约后的安纳托利亚强权',
        },
      ],
      territories: [
        batch1.territories[0],
        {
          id: 'terr_aeolis_coast',
          polityId: 'pol_pergamon',
          nameZh: '伊奥利亚海岸同盟',
          validFrom: -218,
          validTo: -133,
          tier: 'cleruchy',
          osmIds: ['R223476'],
        },
      ],
    };
    fs.writeFileSync(batch2Path, JSON.stringify(batch2, null, 2), 'utf8');

    const upsertIo = createMemoryIo('\n');
    const upsertCode = await runImportCli(
      [batch2Path, '--base-dir', tempDir, '--no-color'],
      { stdin: upsertIo.stdin, stdout: upsertIo.stdout, stderr: upsertIo.stderr },
    );
    assert.equal(upsertCode, 0);
    assert.match(upsertIo.getStdout(), /新增 \+1/);
    assert.match(upsertIo.getStdout(), /更新 ~1/);

    const bundleAfter2 = JSON.parse(
      fs.readFileSync(path.join(tempDir, 'data', 'imports', 'atlas_bundle.json'), 'utf8'),
    );
    assert.equal(bundleAfter2.polities.length, 1, 'Upsert must update pol_pergamon in place');
    assert.equal(bundleAfter2.polities[0].eraSubtitle, '阿帕米亚和约后的安纳托利亚强权');
    assert.equal(bundleAfter2.territories.length, 3, 'Existing untouched + upserted + newly added = 3');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('CLI supports one-click --git-commit and live --hot-reload to /api/data/import', async () => {
  const gitRepoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cli-git-'));
  const remoteServerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cli-remote-'));

  // Prepare temporary Git repository with initial empty atlas_bundle.json
  const bundleDir = path.join(gitRepoDir, 'data', 'imports');
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(
    path.join(bundleDir, 'atlas_bundle.json'),
    `${JSON.stringify(createEmptyAtlasBundle(), null, 2)}\n`,
    'utf8',
  );
  execFileSync('git', ['init'], { cwd: gitRepoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'editor@clioatlas.org'], {
    cwd: gitRepoDir,
    stdio: 'ignore',
  });
  execFileSync('git', ['config', 'user.name', 'Clio Data Editor'], {
    cwd: gitRepoDir,
    stdio: 'ignore',
  });
  execFileSync('git', ['add', '.'], { cwd: gitRepoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'chore: init empty atlas_bundle'], {
    cwd: gitRepoDir,
    stdio: 'ignore',
  });

  // Start live /api/data/import HTTP server
  const app = createApiApp({
    baseDir: remoteServerDir,
    rootSchemaDir: process.cwd(),
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address() as AddressInfo;
    const remoteOrigin = `http://127.0.0.1:${port}`;

    const inputJsonPath = path.join(gitRepoDir, 'seleucid_patch.json');
    fs.writeFileSync(
      inputJsonPath,
      JSON.stringify(
        {
          schemaVersion: '1.0.0',
          polities: [
            {
              id: 'pol_seleucid_antioch',
              nameZh: '塞琉古帝国（安条克盛期）',
              nameEn: 'Seleucid Empire (Antioch)',
              startYear: -312,
              endYear: -63,
              representativeColor: '#0EA5E9',
              borderColor: '#7DD3FC',
              flagId: 'strategoi_wartime',
              capitalName: 'Antiochia ad Orontem',
              capitalCoords: [36.16, 36.2],
            },
          ],
          territories: [
            {
              id: 'terr_syria_seleucis',
              polityId: 'pol_seleucid_antioch',
              nameZh: '塞琉西叙利亚四城核心区',
              validFrom: -300,
              validTo: -64,
              tier: 'metropolis',
              osmIds: ['R184840'],
            },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );

    const io = createMemoryIo();
    const exitCode = await runImportCli(
      [
        inputJsonPath,
        '--base-dir',
        gitRepoDir,
        '--yes',
        '--git-commit',
        '--hot-reload',
        remoteOrigin,
        '--no-color',
      ],
      { stdin: io.stdin, stdout: io.stdout, stderr: io.stderr },
    );

    assert.equal(exitCode, 0, `CLI failed with stderr: ${io.getStderr()}`);
    assert.match(io.getStdout(), /已自动提交 Git 变更/);
    assert.match(io.getStdout(), /已同步热更至/);

    // Verify Git commit history recorded the upsert
    const lastSubject = execFileSync('git', ['log', '-n', '1', '--pretty=%s'], {
      cwd: gitRepoDir,
      encoding: 'utf8',
    }).trim();
    assert.equal(
      lastSubject,
      'chore(data): upsert polities(+1), territories(+1) into atlas_bundle.json',
    );

    // Verify remote server /api/data/export immediately reflects hot-reloaded data
    const expRes = await fetch(`${remoteOrigin}/api/data/export?year=-200`);
    assert.equal(expRes.status, 200);
    const expJson = (await expRes.json()) as any;
    assert.equal(expJson.polities.length, 1);
    assert.equal(expJson.polities[0].id, 'pol_seleucid_antioch');
    assert.equal(expJson.territories.length, 1);
    assert.equal(expJson.territories[0].id, 'terr_syria_seleucis');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(gitRepoDir, { recursive: true, force: true });
    fs.rmSync(remoteServerDir, { recursive: true, force: true });
  }
});

test('parseAndCleanImportJson auto-generates deterministic book/event IDs and CLI --dataset <id> writes finalized dataset + regenerates generatedDatasets.ts', async () => {
  // 1. Deterministic stable primary key generation for books & customEvents omitting `id`
  const rawBookEventJson = JSON.stringify({
    schemaVersion: '1.0.0',
    books: [
      {
        title: '史记·大宛列传',
        titleI18n: { zh: '史记·大宛列传', en: 'Shiji: Account of Dayuan' },
        author: '司马迁',
        year: -91,
      },
    ],
    customEvents: [
      {
        nameZh: '张骞第一次出使西域',
        nameI18n: { zh: '张骞第一次出使西域', en: 'Zhang Qian Embassy to the Western Regions' },
        year: -138,
        locationNameZh: '长安',
        coords: [108.94, 34.34],
      },
    ],
  });
  const clean1 = parseAndCleanImportJson(rawBookEventJson, 'bundle');
  const clean2 = parseAndCleanImportJson(rawBookEventJson, 'bundle');
  assert.equal(clean1.ok, true);
  assert.equal(clean2.ok, true);
  if (clean1.ok && clean2.ok) {
    assert.equal(clean1.normalizationStats.generatedBookIds, 1);
    assert.equal(clean1.normalizationStats.generatedEventIds, 1);
    const b1 = (clean1.cleanedPayload as any).books[0].id;
    const b2 = (clean2.cleanedPayload as any).books[0].id;
    const e1 = (clean1.cleanedPayload as any).customEvents[0].id;
    const e2 = (clean2.cleanedPayload as any).customEvents[0].id;
    assert.match(b1, /^book_[a-z0-9_]+_[0-9a-f]{8}$/);
    assert.equal(b1, b2, 'Repeated cleaning must produce identical deterministic book id');
    assert.match(e1, /^evt_[a-z0-9_]+_[0-9a-f]{8}$/);
    assert.equal(e1, e2, 'Repeated cleaning must produce identical deterministic event id');
  }

  // 2. Legacy dataset migration script backfills polityGroupId and territories[].polityId cleanly
  const migrated = migrateLegacyDatasetPolityIds(
    {
      datasetMeta: { id: 'han_legacy' },
      polities: [
        {
          id: 'han_west',
          startYear: -202,
          endYear: 8,
          capitalCoords: [108.94, 34.34],
        },
        {
          id: 'han_east',
          startYear: 25,
          endYear: 220,
          capitalCoords: [112.45, 34.62],
        },
      ],
      territories: [
        {
          id: 'terr_guanzhong',
          validFrom: -202,
          validTo: 220,
          approxBBox: { minLon: 108, minLat: 33.8, maxLon: 110, maxLat: 35 },
        },
      ],
    },
    'han_legacy',
  );
  assert.equal(migrated.unresolvedTerritoryIds.length, 0);
  assert.equal(migrated.updatedPolities, 2);
  assert.equal(migrated.updatedTerritories, 1);
  assert.equal(migrated.data.polities[0].polityGroupId, 'han_legacy');
  assert.equal(migrated.data.polities[1].polityGroupId, 'han_legacy');
  assert.equal(migrated.data.territories[0].polityId, 'han_west');

  // 3. CLI `--dataset <id>` precipitates finalized dataset directly into data/datasets/<id>.json + regenerates index + git commits both
  const tempRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cli-dataset-'));
  try {
    fs.mkdirSync(path.join(tempRepo, 'data', 'datasets'), { recursive: true });
    fs.mkdirSync(path.join(tempRepo, 'data', 'imports'), { recursive: true });
    fs.mkdirSync(path.join(tempRepo, 'src', 'shared'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRepo, 'data', 'imports', 'atlas_bundle.json'),
      `${JSON.stringify(createEmptyAtlasBundle(), null, 2)}\n`,
      'utf8',
    );
    execFileSync('git', ['init'], { cwd: tempRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'editor@clioatlas.org'], {
      cwd: tempRepo,
      stdio: 'ignore',
    });
    execFileSync('git', ['config', 'user.name', 'Clio Data Editor'], {
      cwd: tempRepo,
      stdio: 'ignore',
    });
    execFileSync('git', ['add', '.'], { cwd: tempRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: tempRepo, stdio: 'ignore' });

    const inputPath = path.join(tempRepo, 'tang_input.json');
    fs.writeFileSync(
      inputPath,
      JSON.stringify({
        schemaVersion: '1.0.0',
        datasetMeta: {
          id: 'tang_chang_an',
          labelEn: 'Tang Dynasty',
          labelZh: '大唐盛世',
        },
        polities: [
          {
            id: 'pol_tang_zhenguan',
            nameZh: '唐朝（贞观之治）',
            nameEn: 'Tang Dynasty (Zhenguan)',
            startYear: 618,
            endYear: 907,
            representativeColor: '#D97706',
            borderColor: '#FDE68A',
            flagId: 'imperial_athens',
            flagLabel: 'TANG',
            capitalName: 'Chang-an',
            capitalCoords: [108.94, 34.34],
          },
        ],
        territories: [
          {
            id: 'terr_jingzhao',
            polityId: 'pol_tang_zhenguan',
            nameZh: '京兆府核心区',
            validFrom: 618,
            validTo: 907,
            tier: 'metropolis',
            osmIds: ['R913068'],
          },
        ],
      }),
      'utf8',
    );

    const io = createMemoryIo();
    const exitCode = await runImportCli(
      [
        inputPath,
        '--dataset',
        'tang_chang_an',
        '--base-dir',
        tempRepo,
        '--yes',
        '--git-commit',
        '--no-color',
      ],
      { stdin: io.stdin, stdout: io.stdout, stderr: io.stderr },
    );
    assert.equal(exitCode, 0, `CLI --dataset failed: ${io.getStderr()}`);

    const datasetFile = path.join(tempRepo, 'data', 'datasets', 'tang_chang_an.json');
    assert.equal(fs.existsSync(datasetFile), true, 'Expected data/datasets/tang_chang_an.json');
    const savedDs = JSON.parse(fs.readFileSync(datasetFile, 'utf8'));
    assert.equal(savedDs.datasetMeta.id, 'tang_chang_an');
    assert.equal(savedDs.polities.length, 1);
    assert.equal(savedDs.territories.length, 1);

    // Ensure atlas_bundle.json stayed empty!
    const savedBundle = JSON.parse(
      fs.readFileSync(path.join(tempRepo, 'data', 'imports', 'atlas_bundle.json'), 'utf8'),
    );
    assert.equal(savedBundle.polities.length, 0);

    // Ensure generatedDatasets.ts auto-discovered tang_chang_an.json
    const genIndexPath = path.join(tempRepo, 'src', 'shared', 'generatedDatasets.ts');
    assert.equal(fs.existsSync(genIndexPath), true);
    const genIndexText = fs.readFileSync(genIndexPath, 'utf8');
    assert.match(genIndexText, /tang_chang_an\.json/);
    assert.match(genIndexText, /"tang_chang_an"/);

    // Reject combining --dataset with non-bundle --target
    const badIo = createMemoryIo();
    const badCode = await runImportCli(
      [inputPath, '--dataset', 'tang_chang_an', '--target', 'books', '--base-dir', tempRepo, '--no-color'],
      { stdin: badIo.stdin, stdout: badIo.stdout, stderr: badIo.stderr },
    );
    assert.notEqual(badCode, 0);
  } finally {
    fs.rmSync(tempRepo, { recursive: true, force: true });
  }
});
