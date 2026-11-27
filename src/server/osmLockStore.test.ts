import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  DEFAULT_AUTO_ACCEPT_THRESHOLD,
  formatLowConfidenceReviewTable,
  resolveTerritoriesInBundle,
  scoreNominatimCandidates,
} from '../../scripts/resolve-osm-ids';
import {
  buildOsmLockEntry,
  computeGeometrySha256,
  detectOsmLockDrift,
  loadOrSyncLockedOsmGeometries,
  readLocalOsmGeometryArchive,
  readOsmLockFile,
  writeLocalOsmGeometryArchive,
  writeOsmLockFile,
} from './osmLockStore';
import { AtlasImportBundle, GeoJsonMultiPolygon } from '../types/history';

function makeSquareMultiPolygon(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
): GeoJsonMultiPolygon {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [minLon, minLat],
          [maxLon, minLat],
          [maxLon, maxLat],
          [minLon, maxLat],
          [minLon, minLat],
        ],
      ],
    ],
  };
}

test('Confidence-scored OSM resolver auto-accepts high-confidence hits, flags ambiguous/drifted hits with Top-3 candidates, and supports interactive review selection', async () => {
  const sampleBundle: AtlasImportBundle = {
    schemaVersion: '1.0.0',
    polities: [
      {
        id: 'pol_test_osm',
        nameZh: '测试政权',
        nameEn: 'Test Polity',
        eraSubtitle: 'Test',
        startYear: -500,
        endYear: -400,
        representativeColor: '#2563EB',
        borderColor: '#93C5FD',
        flagLabel: 'TEST',
        capitalName: 'Athens',
        capitalCoords: [23.7275, 37.9838],
        historicalSummary: 'Test polity.',
        sourceCitation: 'Test',
      },
    ],
    territories: [
      {
        id: 'terr_high_conf',
        polityId: 'pol_test_osm',
        nameZh: '高置信度阿提卡',
        validFrom: -500,
        validTo: -404,
        tier: 'metropolis',
        modernAdminNameEn: 'Attica',
        countryCode: 'GR',
        adminLevel: 5,
        osmIds: [],
        approxBBox: { minLon: 23.3, minLat: 37.6, maxLon: 24.2, maxLat: 38.4 },
      },
      {
        id: 'terr_low_conf_ambiguous',
        polityId: 'pol_test_osm',
        nameZh: '低置信度歧义省区',
        validFrom: -500,
        validTo: -404,
        tier: 'allied_tribute',
        modernAdminNameEn: 'Alexandria',
        countryCode: 'EG',
        adminLevel: 4,
        osmIds: [],
        approxBBox: { minLon: 29.4, minLat: 30.8, maxLon: 30.2, maxLat: 31.4 },
      },
    ],
    populationNodes: [],
    nightLightNodes: [],
    transportRoutes: [],
    mortalityCatastrophes: [],
    speciesDiscoveries: [],
    spaceMissions: [],
    books: [],
    customEvents: [],
  };

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('nominatim.openstreetmap.org') && url.includes('Attica')) {
      return new Response(
        JSON.stringify([
          {
            osm_type: 'relation',
            osm_id: 957707,
            category: 'boundary',
            type: 'administrative',
            name: 'Attica',
            display_name: 'Attica, Greece',
            extratags: { admin_level: '5' },
            boundingbox: ['37.64', '38.34', '23.34', '24.14'],
            importance: 0.85,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('nominatim.openstreetmap.org') && url.includes('Alexandria')) {
      // Return 3 ambiguous/offset candidates inside tolerance so all 3 are evaluated and confidence drops below 0.78
      return new Response(
        JSON.stringify([
          {
            osm_type: 'relation',
            osm_id: 500001,
            category: 'boundary',
            type: 'administrative',
            name: 'Alexandria District',
            display_name: 'Alexandria District, Egypt',
            extratags: { admin_level: '7' },
            boundingbox: ['30.55', '31.00', '29.70', '30.35'],
            importance: 0.4,
          },
          {
            osm_type: 'relation',
            osm_id: 500002,
            category: 'boundary',
            type: 'administrative',
            name: 'New Alexandria',
            display_name: 'New Alexandria, Egypt',
            extratags: { admin_level: '7' },
            boundingbox: ['30.60', '31.05', '29.65', '30.30'],
            importance: 0.39,
          },
          {
            osm_type: 'way',
            osm_id: 500003,
            category: 'place',
            type: 'city',
            name: 'Alexandria Port',
            display_name: 'Alexandria Port, Egypt',
            boundingbox: ['31.05', '31.25', '29.80', '30.05'],
            importance: 0.3,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ elements: [] }), { status: 200 });
  };

  // 1. Non-interactive pass: high confidence auto-accepted, low confidence queued for manual review with Top-3 candidates
  const nonInteractiveReport = await resolveTerritoriesInBundle(sampleBundle, {
    rateLimitMs: 0,
    fetchImpl: mockFetch,
    autoAcceptThreshold: DEFAULT_AUTO_ACCEPT_THRESHOLD,
  });

  assert.equal(nonInteractiveReport.resolvedCount, 1);
  assert.equal(nonInteractiveReport.needsReviewCount, 1);
  assert.deepEqual(nonInteractiveReport.needsReviewIds, ['terr_low_conf_ambiguous']);

  const highItem = nonInteractiveReport.items.find((i) => i.id === 'terr_high_conf')!;
  assert.equal(highItem.decision, 'auto_accepted');
  assert.ok((highItem.confidence ?? 0) >= DEFAULT_AUTO_ACCEPT_THRESHOLD);
  assert.deepEqual(highItem.osmIds, ['R957707']);

  const lowItem = nonInteractiveReport.items.find((i) => i.id === 'terr_low_conf_ambiguous')!;
  assert.equal(lowItem.decision, 'needs_review');
  assert.equal(lowItem.osmIds.length, 0, 'Low-confidence territory must not auto-write osmIds');
  assert.equal(lowItem.topCandidates.length, 3, 'Must surface Top-3 candidates for review');
  assert.ok(typeof lowItem.topCandidates[0].centroidOffsetKm === 'number');
  assert.ok(typeof lowItem.topCandidates[0].bboxIoU === 'number');

  const reviewTable = formatLowConfidenceReviewTable(
    sampleBundle.territories[1],
    lowItem.topCandidates,
  );
  assert.match(reviewTable, /terr_low_conf_ambiguous/);
  assert.match(reviewTable, /R500001/);
  assert.match(reviewTable, /km/);

  // 2. Interactive review hook selects candidate #2 -> decision becomes manual_selected
  const manualReport = await resolveTerritoriesInBundle(sampleBundle, {
    rateLimitMs: 0,
    fetchImpl: mockFetch,
    onLowConfidenceReview: async (_terr, topCandidates) => [topCandidates[1].osmId],
  });
  assert.equal(manualReport.resolvedCount, 2);
  assert.equal(manualReport.needsReviewCount, 0);
  const manualItem = manualReport.items.find((i) => i.id === 'terr_low_conf_ambiguous')!;
  assert.equal(manualItem.decision, 'manual_selected');
  assert.deepEqual(manualItem.osmIds, [lowItem.topCandidates[1].osmId]);

  // 3. Pure scoring sanity check: closer bbox & exact name ranks first
  const ranked = scoreNominatimCandidates(
    [
      {
        osm_type: 'relation',
        osm_id: 2,
        category: 'boundary',
        type: 'administrative',
        name: 'Attica Far',
        boundingbox: ['37.3', '37.9', '22.95', '23.55'],
      },
      {
        osm_type: 'relation',
        osm_id: 1,
        category: 'boundary',
        type: 'administrative',
        name: 'Attica',
        extratags: { admin_level: '5' },
        boundingbox: ['37.65', '38.34', '23.35', '24.11'],
      },
    ],
    {
      modernAdminNameEn: 'Attica',
      approxBBox: { minLon: 23.3, minLat: 37.6, maxLon: 24.2, maxLat: 38.4 },
      adminLevel: 5,
    },
  );
  assert.equal(ranked[0].osmId, 'R1');
  assert.ok(ranked[0].confidence > ranked[1].confidence);
});

test('Persistent OSM geometry lock store hydrates from R2 archive without upstream API calls and enforces SHA-256 drift detection', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clio-osm-lock-'));
  try {
    const geomAttica = makeSquareMultiPolygon(23.35, 37.65, 24.1, 38.34);
    const geomCrete = makeSquareMultiPolygon(23.5, 34.85, 26.3, 35.65);

    // 1. Round-trip write & read of data/cache/osm_lock.json and .cache/osm-geometries/osm_geometries_v1.json.gz
    const lockFile = readOsmLockFile(tempDir, 'https://r2.test.local/osm-archive');
    lockFile.entries.R957707 = buildOsmLockEntry('R957707', geomAttica, {
      source: 'seed',
      adminLevel: 5,
    });
    writeOsmLockFile(tempDir, lockFile);
    writeLocalOsmGeometryArchive(tempDir, { R957707: geomAttica });

    const reloadedLock = readOsmLockFile(tempDir);
    assert.equal(reloadedLock.entries.R957707.sha256, computeGeometrySha256(geomAttica));
    assert.equal(reloadedLock.entries.R957707.adminLevel, 5);
    assert.equal(readLocalOsmGeometryArchive(tempDir).size, 1);

    // 2. Fresh machine (no local .cache) hydrates from Cloudflare R2 gzipped archive with ZERO upstream Nominatim calls
    const freshMachineDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clio-osm-fresh-'));
    try {
      const r2Payload = zlib.gzipSync(
        Buffer.from(
          JSON.stringify({
            schemaVersion: '1.0.0',
            geometries: { R957707: geomAttica, R123456: geomCrete },
          }),
          'utf8',
        ),
      );

      let nominatimCalls = 0;
      let r2Calls = 0;
      const r2Result = await loadOrSyncLockedOsmGeometries({
        baseDir: freshMachineDir,
        requiredIds: ['R957707', 'R123456'],
        archiveBaseUrl: 'https://r2.test.local/osm-archive',
        allowUpstreamFetch: true,
        persistUpdates: true,
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.startsWith('https://r2.test.local/osm-archive/')) {
            r2Calls++;
            return new Response(r2Payload, {
              status: 200,
              headers: { 'Content-Type': 'application/gzip' },
            });
          }
          if (url.includes('nominatim.openstreetmap.org')) {
            nominatimCalls++;
          }
          return new Response('not found', { status: 404 });
        },
      });

      assert.equal(r2Calls, 1);
      assert.equal(nominatimCalls, 0, 'R2 hydration must eliminate upstream Nominatim calls');
      assert.equal(r2Result.stats.fromR2Archive, 2);
      assert.equal(r2Result.stats.missingIds.length, 0);
      assert.equal(Object.keys(r2Result.geometries).length, 2);
      assert.equal(
        readLocalOsmGeometryArchive(freshMachineDir).size,
        2,
        'Hydrated geometries must be persisted to local .cache archive',
      );
      assert.equal(
        Object.keys(readOsmLockFile(freshMachineDir).entries).length,
        2,
        'Lockfile must record SHA-256 and bbox entries for hydrated geometries',
      );

      // 3. Tamper/drift detection: severe geometry shift triggers drift warning & throws under strictLock: true
      const driftedGeom = makeSquareMultiPolygon(10.0, 40.0, 12.0, 42.0);
      const drift = detectOsmLockDrift(r2Result.lockFile.entries.R957707, driftedGeom);
      assert.notEqual(drift.expectedSha256, drift.actualSha256);
      assert.equal(drift.severeDrift, true);
      assert.ok(drift.bboxShiftDeg > 10);

      writeLocalOsmGeometryArchive(freshMachineDir, {
        R957707: driftedGeom,
        R123456: geomCrete,
      });

      await assert.rejects(
        () =>
          loadOrSyncLockedOsmGeometries({
            baseDir: freshMachineDir,
            requiredIds: ['R957707'],
            allowUpstreamFetch: false,
            strictLock: true,
          }),
        /OSM lock integrity failure/,
      );
    } finally {
      fs.rmSync(freshMachineDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
