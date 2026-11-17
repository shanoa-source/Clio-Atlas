import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { PMTiles, Source, TileType } from 'pmtiles';
import {
  buildTileArtifactPublicUrl,
  DEFAULT_TILES_CDN_BASE_URL,
  resolveTilesPublicBaseUrl,
} from '../../scripts/build-pmtiles';
import { createApiApp } from '../../server';
import { resolveDetailEpochForYear } from './pmtilesClient';
import { buildPmtilesArchiveFromLayers } from '../server/mvtPmtilesCompiler';
import { DualRateTimelineStore } from '../store/timelineStore';
import { TemporalManifest } from '../types/pmtilesManifest';
import { GeopoliticalGpuAnimator } from '../utils/polityTransitionEngine';

class BufferSource implements Source {
  private buf: Uint8Array;
  private key: string;

  constructor(buf: Uint8Array, key = 'memory://test.pmtiles') {
    this.buf = buf;
    this.key = key;
  }

  getKey(): string {
    return this.key;
  }

  async getBytes(offset: number, length: number) {
    const slice = this.buf.slice(offset, Math.min(this.buf.length, offset + length));
    return {
      data: slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
    };
  }
}

test('PMTiles v3 binary compiler produces spec-compliant header, vector_layers metadata, and non-empty MVT tiles readable by official pmtiles JS', async () => {
  const archiveBytes = buildPmtilesArchiveFromLayers({
    archiveName: 'unit_test_macro',
    description: 'Unit test PMTiles archive',
    minZoom: 0,
    maxZoom: 3,
    bounds: { minLon: 20.0, minLat: 35.0, maxLon: 28.0, maxLat: 41.0 },
    center: [23.72, 37.98, 2],
    layers: [
      {
        layerName: 'polity_spans',
        minZoom: 0,
        maxZoom: 3,
        featureCollection: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: 1,
              properties: {
                fid: 1,
                id: 'terr_attica',
                nameZh: '阿提卡',
                tier: 'metropolis',
              },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [23.3, 37.6],
                    [24.1, 37.6],
                    [24.1, 38.3],
                    [23.3, 38.3],
                    [23.3, 37.6],
                  ],
                ],
              },
            },
          ],
        },
      },
      {
        layerName: 'polity_borders',
        minZoom: 0,
        maxZoom: 3,
        featureCollection: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: 101,
              properties: {
                fid: 101,
                id: 'terr_attica',
                isCore: true,
              },
              geometry: {
                type: 'LineString',
                coordinates: [
                  [23.3, 37.6],
                  [24.1, 37.6],
                  [24.1, 38.3],
                ],
              },
            },
          ],
        },
      },
    ],
  });

  const pmtiles = new PMTiles(new BufferSource(archiveBytes));
  const header = await pmtiles.getHeader();
  assert.equal(header.specVersion, 3);
  assert.equal(header.tileType, TileType.Mvt);
  assert.equal(header.minZoom, 0);
  assert.equal(header.maxZoom, 3);
  assert.ok(header.numAddressedTiles > 0, 'Expected addressed tiles > 0');

  const metadata = (await pmtiles.getMetadata()) as any;
  assert.ok(Array.isArray(metadata.vector_layers));
  const layerIds = metadata.vector_layers.map((l: any) => l.id);
  assert.deepEqual(layerIds, ['polity_spans', 'polity_borders']);

  const rootTile = await pmtiles.getZxy(0, 0, 0);
  assert.ok(rootTile && rootTile.data.byteLength > 0, 'Expected non-empty Z0/0/0 MVT payload');
});

test('Pre-built Two-Tier PMTiles artifacts & HTTP 206 Byte-Range server work end-to-end with pmtiles FetchSource', async () => {
  const tilesDir = path.join(process.cwd(), 'public', 'tiles');
  const manifestPath = path.join(tilesDir, 'temporal_manifest.json');
  assert.equal(fs.existsSync(manifestPath), true, 'temporal_manifest.json must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TemporalManifest;
  assert.equal(manifest.schemaVersion, '1.0.0');
  assert.equal(DEFAULT_TILES_CDN_BASE_URL, 'https://tiles.clioatlas.org');
  assert.equal(resolveTilesPublicBaseUrl(''), 'https://tiles.clioatlas.org');
  assert.equal(resolveTilesPublicBaseUrl('https://cdn.example.org///'), 'https://cdn.example.org');
  assert.equal(
    buildTileArtifactPublicUrl('/atlas_macro_z0_z4.pmtiles', 'https://tiles.clioatlas.org/'),
    'https://tiles.clioatlas.org/atlas_macro_z0_z4.pmtiles',
  );
  assert.equal(buildTileArtifactPublicUrl('atlas_macro_z0_z4.pmtiles', '/tiles/'), '/tiles/atlas_macro_z0_z4.pmtiles');

  assert.equal(manifest.macroArchive.url, 'https://tiles.clioatlas.org/atlas_macro_z0_z4.pmtiles');
  assert.equal(manifest.macroArchive.minZoom, 0);
  assert.equal(manifest.macroArchive.maxZoom, 4);
  assert.equal(manifest.detailEpochs.length, 3);
  for (const ep of manifest.detailEpochs) {
    assert.ok(
      ep.url.startsWith('https://tiles.clioatlas.org/atlas_detail_') && ep.url.endsWith('.pmtiles'),
      `Expected detail epoch URL on R2 CDN, got ${ep.url}`,
    );
  }
  assert.ok(manifest.yearTransitions.length >= 10);

  // Epoch resolver accurately maps Bronze Age (-1450), Classical Athens (-454), and Roman Principate (117)
  assert.equal(resolveDetailEpochForYear(manifest, -1450)?.id, 'bronze');
  assert.equal(resolveDetailEpochForYear(manifest, -454)?.id, 'classical');
  assert.equal(resolveDetailEpochForYear(manifest, 117)?.id, 'roman');

  // Verify GeopoliticalGpuAnimator manifest O(log K) lookup across historical epochs
  const animator = new GeopoliticalGpuAnimator();
  assert.equal(animator.bindTemporalManifest(manifest), true);
  assert.equal(animator.bindTemporalManifest(manifest), false); // Idempotent

  const bronzeSync = animator.syncYearFromManifest(-1450, 1000, { immediate: true });
  assert.equal(bronzeSync.changed, true);
  assert.ok(
    bronzeSync.frame.unboundedCohorts.some((c) => c.alpha > 0.99),
    'Expected Mycenaean/Minoan unbounded horizon cohort active at 1450 BCE',
  );

  const athensSync = animator.syncYearFromManifest(-454, 2000, { immediate: true });
  assert.equal(athensSync.changed, true);
  assert.ok(
    athensSync.frame.fills.some((f) => f.alpha > 0.2),
    'Expected Delian League demarcated fills active at 454 BCE',
  );

  const romanSync = animator.syncYearFromManifest(117, 3000, { immediate: true });
  assert.equal(romanSync.changed, true);
  assert.ok(
    romanSync.frame.fills.filter((f) => f.alpha > 0.2).length >= 5,
    'Expected Roman Principate provincial fills active at 117 CE',
  );

  // Start Express API server on ephemeral port and verify HTTP 206 Byte-Range + pmtiles FetchSource
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const rangeRes = await fetch(`${baseUrl}/tiles/atlas_macro_z0_z4.pmtiles`, {
      headers: { Range: 'bytes=0-16383' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.match(rangeRes.headers.get('content-range') || '', /^bytes 0-16383\/\d+$/);
    const etag = rangeRes.headers.get('etag') || '';
    assert.ok(etag.length > 2 && !etag.startsWith('W/'), 'Expected strong ETag for pmtiles cache');
    const buf = await rangeRes.arrayBuffer();
    assert.equal(buf.byteLength, 16384);

    // Official pmtiles client over real HTTP FetchSource
    const remoteMacro = new PMTiles(`${baseUrl}/tiles/atlas_macro_z0_z4.pmtiles`);
    const remoteHeader = await remoteMacro.getHeader();
    assert.equal(remoteHeader.specVersion, 3);
    assert.equal(remoteHeader.maxZoom, 4);
    const z2Tile = await remoteMacro.getZxy(2, 2, 1);
    assert.ok(z2Tile && z2Tile.data.byteLength > 0, 'Expected non-empty Z2 Mediterranean tile');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('DualRateTimelineStore decouples 60Hz liveYear scrubbing from throttled settledYear React subscribers', () => {
  const store = new DualRateTimelineStore(-480, 500);
  let liveEvents = 0;
  let settledEvents = 0;

  const unsubLive = store.subscribeLiveYear(() => {
    liveEvents++;
  });
  const unsubSettled = store.subscribeSettledYear(() => {
    settledEvents++;
  });

  // Simulate 100 rapid 60Hz pointer scrub frames from -480 to -381
  for (let i = 1; i <= 100; i++) {
    store.setYear(-480 + i, { immediateSettled: false });
  }

  assert.equal(store.getLiveYear(), -380);
  assert.equal(liveEvents, 100, 'Every 1-year scrub frame must notify imperative liveYear listeners');
  assert.ok(
    settledEvents <= 2,
    `Expected throttled settledYear listeners to fire at most twice during rapid burst, got ${settledEvents}`,
  );

  // Pointer-up flushes settledYear immediately and cancels pending timer
  store.flushSettledNow();
  assert.equal(store.getSettledYear(), -380);

  // Year 0 astronomical/historical sanitization -> -1 BCE
  store.setYear(0, { immediateSettled: true });
  assert.equal(store.getLiveYear(), -1);
  assert.equal(store.getSettledYear(), -1);

  unsubLive();
  unsubSettled();
});
