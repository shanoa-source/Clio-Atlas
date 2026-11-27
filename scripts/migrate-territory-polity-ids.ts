import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ImportedPolityRecord,
  ImportedTerritoryRecord,
} from '../src/types/history';

export interface MigratePolityIdsResult {
  updatedPolities: number;
  updatedTerritories: number;
  unresolvedTerritoryIds: string[];
  data: Record<string, any>;
}

function intervalsOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return Math.max(a0, b0) <= Math.min(a1, b1);
}

/**
 * Migrates legacy dataset/bundle JSON records that omit `territories[].polityId`:
 * - When a dataset contains multiple sequential non-overlapping polity phases (e.g., Classical Athens
 *   5 phases or Roman Principate 3 phases) without `polityGroupId`, assigns a shared `polityGroupId`
 *   derived from `datasetMeta.id` (or fallback filename slug) so continuous multi-phase territories
 *   smoothly track successor phases without ever leaking to unrelated concurrent empires.
 * - Populates missing `territories[].polityId` with the earliest overlapping polity (breaking ties
 *   by nearest capital coordinate to `approxBBox` centroid).
 */
export function migrateLegacyDatasetPolityIds(
  rawData: Record<string, any>,
  fallbackGroupSlug?: string,
): MigratePolityIdsResult {
  const data = JSON.parse(JSON.stringify(rawData)) as Record<string, any>;
  const polities: ImportedPolityRecord[] = Array.isArray(data.polities) ? data.polities : [];
  const territories: Array<Partial<ImportedTerritoryRecord> & Record<string, any>> = Array.isArray(
    data.territories,
  )
    ? data.territories
    : [];

  let updatedPolities = 0;
  let updatedTerritories = 0;
  const unresolvedTerritoryIds: string[] = [];

  const metaId =
    data.datasetMeta && typeof data.datasetMeta.id === 'string' && data.datasetMeta.id.trim()
      ? data.datasetMeta.id.trim()
      : fallbackGroupSlug;

  // Check if all polities in this dataset form a sequential single-civilization chain (pairwise non-overlapping)
  const sortedPols = polities.slice().sort((a, b) => a.startYear - b.startYear);
  let isSequentialChain = sortedPols.length >= 2;
  for (let i = 1; i < sortedPols.length; i++) {
    if (sortedPols[i].startYear <= sortedPols[i - 1].endYear) {
      isSequentialChain = false;
      break;
    }
  }

  // Assign shared polityGroupId if a multi-phase sequential dataset has territories spanning across phases
  const hasMultiPhaseTerritory =
    isSequentialChain &&
    territories.some((t) => {
      if (typeof t.validFrom !== 'number' || typeof t.validTo !== 'number') return false;
      const matchingCount = polities.filter((p) =>
        intervalsOverlap(p.startYear, p.endYear, t.validFrom as number, t.validTo as number),
      ).length;
      return matchingCount >= 2;
    });

  if (hasMultiPhaseTerritory && metaId) {
    for (const p of polities) {
      if (!p.polityGroupId) {
        p.polityGroupId = metaId;
        updatedPolities++;
      }
    }
  }

  for (const terr of territories) {
    if (typeof terr.polityId === 'string' && terr.polityId.trim().length > 0) {
      continue;
    }
    if (typeof terr.validFrom !== 'number' || typeof terr.validTo !== 'number') {
      unresolvedTerritoryIds.push(String(terr.id ?? '<unknown>'));
      continue;
    }

    const overlapping = polities
      .filter((p) => intervalsOverlap(p.startYear, p.endYear, terr.validFrom!, terr.validTo!))
      .sort((a, b) => a.startYear - b.startYear);

    if (overlapping.length === 0) {
      unresolvedTerritoryIds.push(String(terr.id ?? '<unknown>'));
      continue;
    }

    let picked = overlapping[0];
    if (overlapping.length > 1 && terr.approxBBox) {
      // If overlapping polities start simultaneously (concurrent states), pick nearest capital;
      // if sequential phases of the same state, pick the earliest phase covering validFrom.
      const firstSpan = overlapping.filter((p) =>
        intervalsOverlap(p.startYear, p.endYear, terr.validFrom!, terr.validFrom!),
      );
      const candidates = firstSpan.length > 0 ? firstSpan : overlapping;
      if (candidates.length === 1) {
        picked = candidates[0];
      } else {
        const cx = (terr.approxBBox.minLon + terr.approxBBox.maxLon) * 0.5;
        const cy = (terr.approxBBox.minLat + terr.approxBBox.maxLat) * 0.5;
        let bestDistSq = Infinity;
        for (const cand of candidates) {
          const dx = cand.capitalCoords[0] - cx;
          const dy = cand.capitalCoords[1] - cy;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            picked = cand;
          }
        }
      }
    }

    // Insert polityId cleanly right after id for readable JSON formatting
    const reordered: Record<string, any> = {};
    let inserted = false;
    for (const [k, v] of Object.entries(terr)) {
      reordered[k] = v;
      if (k === 'id') {
        reordered.polityId = picked.id;
        inserted = true;
      }
    }
    if (!inserted) {
      reordered.polityId = picked.id;
    }
    Object.keys(terr).forEach((k) => delete terr[k]);
    Object.assign(terr, reordered);
    updatedTerritories++;
  }

  return {
    updatedPolities,
    updatedTerritories,
    unresolvedTerritoryIds,
    data,
  };
}

function runCli(): void {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(
      [
        'Usage: npx tsx scripts/migrate-territory-polity-ids.ts <file.json> [--dry-run]',
        '       npx tsx scripts/migrate-territory-polity-ids.ts --all-datasets [--dry-run]',
        '',
        'Backfills required territories[].polityId (and sequential polityGroupId) on legacy JSON datasets.',
      ].join('\n'),
    );
    return;
  }

  const dryRun = args.includes('--dry-run');
  const allDatasets = args.includes('--all-datasets');
  const __filename = fileURLToPath(import.meta.url);
  const rootDir = path.resolve(path.dirname(__filename), '..');

  const files: string[] = [];
  if (allDatasets) {
    const datasetsDir = path.join(rootDir, 'data', 'datasets');
    for (const entry of fs.readdirSync(datasetsDir).sort()) {
      if (entry.endsWith('.json') && entry !== 'solar_system.json') {
        files.push(path.join(datasetsDir, entry));
      }
    }
  } else {
    for (const arg of args) {
      if (!arg.startsWith('-')) {
        files.push(path.resolve(process.cwd(), arg));
      }
    }
  }

  for (const filePath of files) {
    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exitCode = 1;
      continue;
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const slug = path.basename(filePath, '.json');
    const res = migrateLegacyDatasetPolityIds(raw, slug);
    const rel = path.relative(rootDir, filePath);
    console.log(
      `[migrate-polity-ids] ${rel}: +${res.updatedPolities} polityGroupId, +${res.updatedTerritories} territories[].polityId, unresolved=${res.unresolvedTerritoryIds.length}`,
    );
    if (res.unresolvedTerritoryIds.length > 0) {
      console.error(`  Unresolved territory IDs: ${res.unresolvedTerritoryIds.join(', ')}`);
      process.exitCode = 2;
    }
    if (!dryRun && (res.updatedPolities > 0 || res.updatedTerritories > 0)) {
      fs.writeFileSync(filePath, `${JSON.stringify(res.data, null, 2)}\n`, 'utf8');
    }
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  runCli();
}
