import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverBackendDatasetsFromDisk, loadBundleFromDisk } from '../src/server/dataImportService';
import {
  LOCAL_OSM_ARCHIVE_RELATIVE_PATH,
  loadOrSyncLockedOsmGeometries,
  OSM_LOCK_RELATIVE_PATH,
} from '../src/server/osmLockStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const strictLock = args.includes('--strict');
  const noUpstream = args.includes('--offline');

  const detected = discoverBackendDatasetsFromDisk(ROOT_DIR);
  const imported = loadBundleFromDisk(ROOT_DIR);
  const allTerritories = [...detected.mergedBundle.territories, ...imported.territories];

  const requiredIds = Array.from(
    new Set(allTerritories.flatMap((t) => t.osmIds).filter((id) => /^[RW]\d+$/.test(id))),
  ).sort();

  const adminLevelByOsmId = new Map<string, number>();
  for (const t of allTerritories) {
    if (typeof t.adminLevel === 'number') {
      for (const oid of t.osmIds) {
        if (!adminLevelByOsmId.has(oid)) {
          adminLevelByOsmId.set(oid, t.adminLevel);
        }
      }
    }
  }

  const res = await loadOrSyncLockedOsmGeometries({
    baseDir: ROOT_DIR,
    requiredIds,
    allowUpstreamFetch: !noUpstream,
    strictLock,
    persistUpdates: true,
    adminLevelByOsmId,
  });

  console.log(
    `[osm:lock] Verified ${res.stats.requestedCount} OSM IDs -> local=${res.stats.fromLocalArchive}, legacyTmp=${res.stats.fromLegacyTmp}, r2=${res.stats.fromR2Archive}, upstream=${res.stats.fromUpstreamNominatim}, missing=${res.stats.missingIds.length}, driftWarnings=${res.stats.driftWarnings.length}`,
  );
  console.log(`[osm:lock] Lockfile: ${OSM_LOCK_RELATIVE_PATH}`);
  console.log(`[osm:lock] Local persistent archive (upload to R2): ${LOCAL_OSM_ARCHIVE_RELATIVE_PATH}`);

  if (res.stats.driftWarnings.length > 0) {
    for (const d of res.stats.driftWarnings) {
      console.warn(
        `  [DRIFT] ${d.osmId}: sha changed (${d.expectedSha256.slice(0, 8)} -> ${d.actualSha256.slice(0, 8)}), bboxShift=${d.bboxShiftDeg}°, areaRatioDelta=${d.areaRatioDelta}${d.severeDrift ? ' [SEVERE]' : ''}`,
      );
    }
  }

  if (res.stats.missingIds.length > 0) {
    console.error(`[osm:lock] Missing OSM IDs: ${res.stats.missingIds.join(', ')}`);
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error('[osm:lock] Fatal error:', err);
  process.exit(1);
});
