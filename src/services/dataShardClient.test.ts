import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { packDataShards } from '../../scripts/pack-data';
import { createApiApp } from '../../server';
import {
  getDataShardIndexMetadata,
  getLoadedEpochShardIds,
  resetLoadedEpochShards,
} from '../shared/atlasDataLayer';
import { DataEpochShardPayload, DataShardIndex } from '../types/dataShards';
import {
  ensureDataShardsForYear,
  getLoadedDataShardIds,
  loadDataShardIndex,
  resetDataShardClientCache,
  resolveAdjacentDataShards,
  resolveDataShardsForWindow,
} from './dataShardClient';

test('data:pack compiles public/data/index.json (< 10 KB) and per-epoch business attribute shards with auto-bucketing for new civilizations', () => {
  // 1. Verify committed/built public/data/index.json & epochs/*.json artifacts
  const publicDataDir = path.join(process.cwd(), 'public', 'data');
  const indexPath = path.join(publicDataDir, 'index.json');
  assert.equal(fs.existsSync(indexPath), true, 'public/data/index.json must exist');

  const indexRaw = fs.readFileSync(indexPath, 'utf8');
  const indexBytes = Buffer.byteLength(indexRaw, 'utf8');
  assert.ok(
    indexBytes < 10 * 1024,
    `public/data/index.json must stay strictly < 10 KB, got ${indexBytes} bytes`,
  );

  const index = JSON.parse(indexRaw) as DataShardIndex;
  assert.equal(index.schemaVersion, '1.0.0');
  assert.deepEqual(index.globalBounds, { minYear: -1600, maxYear: 180 });
  assert.equal(index.presets.length, 3);
  assert.deepEqual(
    index.epochs.map((e) => e.id),
    ['bronze', 'classical', 'roman'],
  );

  for (const ep of index.epochs) {
    assert.match(ep.hash, /^[0-9a-f]{12}$/);
    const shardPath = path.join(publicDataDir, ep.fileName);
    assert.equal(fs.existsSync(shardPath), true, `Missing epoch shard ${ep.fileName}`);
    const shard = JSON.parse(fs.readFileSync(shardPath, 'utf8')) as DataEpochShardPayload;
    assert.equal(shard.epochId, ep.id);
    assert.equal(shard.hash, ep.hash);
    assert.ok(shard.polities.length >= 1, `Expected polities in shard ${ep.id}`);
    assert.ok(shard.territories.length >= 1, `Expected territories in shard ${ep.id}`);
  }

  // 2. Verify isolated packDataShards auto-buckets uncovered Tang era (618..907 CE) with full business layers
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clio-data-pack-'));
  try {
    fs.mkdirSync(path.join(tempDir, 'data', 'datasets'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'data', 'imports'), { recursive: true });
    fs.copyFileSync(
      path.join(process.cwd(), 'data', 'epochs.json'),
      path.join(tempDir, 'data', 'epochs.json'),
    );
    fs.copyFileSync(
      path.join(process.cwd(), 'data', 'datasets', 'classical_athens.json'),
      path.join(tempDir, 'data', 'datasets', 'classical_athens.json'),
    );
    fs.writeFileSync(
      path.join(tempDir, 'data', 'imports', 'atlas_bundle.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        polities: [
          {
            id: 'pol_tang_pack',
            nameZh: '唐朝（长安）',
            nameEn: 'Tang Dynasty (Chang-an)',
            eraSubtitle: '盛唐',
            startYear: 618,
            endYear: 907,
            representativeColor: '#D97706',
            borderColor: '#FDE68A',
            flagId: 'imperial_athens',
            flagLabel: 'TANG',
            capitalName: 'Chang-an',
            capitalCoords: [108.94, 34.34],
            historicalSummary: 'Tang Dynasty.',
            sourceCitation: 'Old Book of Tang',
          },
        ],
        territories: [
          {
            id: 'terr_tang_jingzhao',
            polityId: 'pol_tang_pack',
            nameZh: '京兆府',
            validFrom: 618,
            validTo: 907,
            tier: 'metropolis',
            osmIds: ['R913068'],
            approxBBox: { minLon: 108.0, minLat: 33.8, maxLon: 110.0, maxLat: 35.0 },
          },
        ],
        populationNodes: [
          {
            id: 'pop_changan',
            nameZh: '长安城坊',
            center: [108.94, 34.34],
            radiusDegLon: 0.25,
            radiusDegLat: 0.25,
            validFrom: 618,
            validTo: 907,
            densityKeyframes: [
              [618, 500],
              [750, 950],
            ],
            estimatedTotalNote: '约百万人口',
          },
        ],
        nightLightNodes: [
          {
            id: 'nl_changan',
            nameZh: '东西市灯火',
            category: 'urban_lamps',
            coords: [108.94, 34.34],
            spreadDeg: 0.2,
            validFrom: 618,
            validTo: 907,
            intensityKeyframes: [[750, 0.92]],
            description: '上元灯市',
          },
        ],
        transportRoutes: [
          {
            id: 'rt_silk_road_hexi',
            nameZh: '长安—敦煌河西走廊官道',
            routeType: 'overland',
            originName: 'Chang-an',
            destinationName: 'Dunhuang',
            openedYear: 618,
            closedYear: 907,
            cargoSummary: 'Silk & tea',
            waypoints: [
              [108.94, 34.34],
              [103.83, 36.06],
              [94.66, 40.14],
            ],
            usageKeyframes: [[750, 320]],
            sourceCitation: 'Old Book of Tang',
          },
        ],
        speciesDiscoveries: [
          {
            id: 'sp_tang_tea',
            commonNameZh: '茶树经典记述',
            scientificName: 'Camellia sinensis',
            classicalSourceName: '茶经 (Chajing)',
            kingdom: 'plantae',
            discovererZh: '陆羽',
            discovererEn: 'Lu Yu',
            discoveryYear: 760,
            locationNameZh: '湖州',
            coords: [120.09, 30.89],
            historicalNote: '陆羽《茶经》系统记述茶树栽培与制茶工艺。',
            sourceCitation: 'Chajing (760 CE)',
          },
        ],
        mortalityCatastrophes: [
          {
            id: 'cat_an_lushan',
            nameZh: '安史之乱',
            causeCategory: 'warfare',
            startYear: 755,
            endYear: 763,
            locationNameZh: '洛阳与中原',
            coords: [112.45, 34.62],
            spreadDeg: 1.5,
            estimatedDeaths: 500000,
            historicalNote: '唐代由盛转衰的重大战乱。',
            sourceCitation: 'Zizhi Tongjian',
          },
        ],
        customEvents: [
          {
            id: 'evt_kaiyuan',
            nameZh: '开元盛世',
            year: 713,
            coords: [108.94, 34.34],
          },
        ],
        books: [],
        spaceMissions: [],
      }),
      'utf8',
    );

    const packed = packDataShards({
      baseDir: tempDir,
      outputDir: path.join(tempDir, 'public', 'data'),
      dataBaseUrl: 'https://tiles.clioatlas.org/data',
    });

    assert.ok(packed.indexByteLength < 10 * 1024);
    assert.deepEqual(packed.index.globalBounds, { minYear: -500, maxYear: 907 });
    const tangMeta = packed.index.epochs.find((e) => e.id === 'epoch_501ce_1000ce');
    assert.ok(tangMeta, 'Expected automatic 500-year shard epoch_501ce_1000ce');
    assert.equal(tangMeta.url, 'https://tiles.clioatlas.org/data/epochs/epoch_501ce_1000ce.json');
    assert.equal(tangMeta.counts.polities, 1);
    assert.equal(tangMeta.counts.populationNodes, 1);
    assert.equal(tangMeta.counts.nightLightNodes, 1);
    assert.equal(tangMeta.counts.transportRoutes, 1);
    assert.equal(tangMeta.counts.speciesDiscoveries, 1);
    assert.equal(tangMeta.counts.mortalityCatastrophes, 1);
    assert.equal(tangMeta.counts.customEvents, 1);
    assert.ok(tangMeta.bbox && tangMeta.bbox.minLon <= 94.66 && tangMeta.bbox.maxLon >= 120.09);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('dataShardClient lazily fetches only index.json + active epoch shard on boot, prefetches adjacent epochs on scrub, and falls back from CDN to local /data/', async () => {
  resetDataShardClientCache();
  resetLoadedEpochShards();

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const origin = `http://127.0.0.1:${addr.port}`;

  try {
    const requestedUrls: string[] = [];
    const trackedFetch: typeof fetch = async (input, init) => {
      const urlStr = String(input);
      requestedUrls.push(urlStr);
      // Simulate unreachable remote CDN so client falls back cleanly to local /data/*
      if (urlStr.startsWith('https://cdn-unreachable.invalid/')) {
        throw new Error('simulated CDN offline');
      }
      const resolved = urlStr.startsWith('/') ? `${origin}${urlStr}` : urlStr;
      return fetch(resolved, init);
    };

    // 1. Initial boot at -454 (Classical Athens) with prefetchAdjacent=false -> ONLY index.json + classical.json fetched!
    const bootShards = await ensureDataShardsForYear(-454, null, {
      fetchImpl: trackedFetch,
      baseUrl: 'https://cdn-unreachable.invalid/data',
      prefetchAdjacent: false,
    });
    assert.equal(bootShards.length, 1);
    assert.equal(bootShards[0].epochId, 'classical');
    assert.deepEqual(getLoadedDataShardIds(), ['classical']);
    assert.deepEqual(getLoadedEpochShardIds(), ['classical']);
    assert.ok(getDataShardIndexMetadata()?.presets.length === 3);

    const shardFetchesOnBoot = requestedUrls.filter((u) => u.includes('/epochs/'));
    assert.equal(
      shardFetchesOnBoot.some((u) => u.includes('bronze.json')),
      false,
      'Must NOT eagerly download bronze.json on Classical Athens boot',
    );
    assert.equal(
      shardFetchesOnBoot.some((u) => u.includes('roman.json')),
      false,
      'Must NOT eagerly download roman.json on Classical Athens boot',
    );
    assert.ok(
      shardFetchesOnBoot.some((u) => u.includes('classical.json?v=')),
      'Expected content-hash cache-busted classical.json request',
    );

    // 2. Adjacent resolver returns bronze & roman neighbors around classical (-454)
    const idx = await loadDataShardIndex({ fetchImpl: trackedFetch });
    assert.ok(idx);
    assert.deepEqual(
      resolveDataShardsForWindow(idx, -454, -454).map((e) => e.id),
      ['classical'],
    );
    assert.deepEqual(
      resolveAdjacentDataShards(idx, -454).map((e) => e.id),
      ['bronze', 'roman'],
    );

    // 3. Re-calling with prefetchAdjacent=true warms neighbor shards in background & caches idempotently
    await ensureDataShardsForYear(-454, null, {
      fetchImpl: trackedFetch,
      prefetchAdjacent: true,
    });
    // Allow microtask/promise background prefetch to settle
    await new Promise((r) => setTimeout(r, 80));
    assert.deepEqual(getLoadedDataShardIds(), ['bronze', 'classical', 'roman']);

    const countBeforeRepeat = requestedUrls.length;
    await ensureDataShardsForYear(117, null, {
      fetchImpl: trackedFetch,
      prefetchAdjacent: true,
    });
    assert.equal(
      requestedUrls.length,
      countBeforeRepeat,
      'Already-loaded shard with matching content hash must hit memory cache with 0 network calls',
    );
  } finally {
    resetDataShardClientCache();
    resetLoadedEpochShards();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
