import fs from 'node:fs';
import path from 'node:path';
import {
  ImportedPolityRecord,
  ImportedTerritoryRecord,
} from '../types/history';
import {
  EpochsConfigFile,
  EpochSliceDefinition,
} from '../types/pmtilesManifest';

export const EPOCHS_CONFIG_RELATIVE_PATH = path.join('data', 'epochs.json');
export const DEFAULT_AUTO_BUCKET_SPAN_YEARS = 500;

export interface TemporalSpanSample {
  fromYear: number;
  toYear: number;
  lon?: number;
  lat?: number;
}

/**
 * Loads `data/epochs.json` if present; otherwise falls back to pure automatic time-window bucketing.
 */
export function loadEpochsConfig(baseDir: string): EpochsConfigFile {
  const cfgPath = path.join(baseDir, EPOCHS_CONFIG_RELATIVE_PATH);
  if (!fs.existsSync(cfgPath)) {
    return {
      schemaVersion: '1.0.0',
      autoBucketSpanYears: DEFAULT_AUTO_BUCKET_SPAN_YEARS,
      epochs: [],
    };
  }
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<EpochsConfigFile>;
  const span =
    typeof parsed.autoBucketSpanYears === 'number' &&
    Number.isInteger(parsed.autoBucketSpanYears) &&
    parsed.autoBucketSpanYears >= 50
      ? parsed.autoBucketSpanYears
      : DEFAULT_AUTO_BUCKET_SPAN_YEARS;
  const epochs: EpochSliceDefinition[] = Array.isArray(parsed.epochs)
    ? parsed.epochs.filter(
        (e): e is EpochSliceDefinition =>
          Boolean(
            e &&
              typeof e.id === 'string' &&
              e.id.trim() &&
              typeof e.fileName === 'string' &&
              e.fileName.trim() &&
              typeof e.minYear === 'number' &&
              typeof e.maxYear === 'number' &&
              e.minYear <= e.maxYear,
          ),
      )
    : [];

  return {
    schemaVersion: '1.0.0',
    autoBucketSpanYears: span,
    epochs,
  };
}

function formatYearTag(year: number): string {
  return year < 0 ? `${Math.abs(year)}bce` : `${year}ce`;
}

function formatYearHumanEn(year: number): string {
  return year < 0 ? `${Math.abs(year)} BCE` : `${year} CE`;
}

function formatYearHumanZh(year: number): string {
  return year < 0 ? `公元前 ${Math.abs(year)} 年` : `公元 ${year} 年`;
}

function computeHistoricalBucketRange(year: number, spanYears: number): [number, number] {
  // Convert historical non-zero year to continuous astronomical index (… -2, -1 -> -1, 1 -> 0, 2 -> 1 …)
  const astro = year < 0 ? year : year - 1;
  const bucketIdx = Math.floor(astro / spanYears);
  const startAstro = bucketIdx * spanYears;
  const endAstro = startAstro + spanYears - 1;
  const minYear = startAstro < 0 ? startAstro : startAstro + 1;
  const maxYear = endAstro < 0 ? endAstro : endAstro + 1;
  return [minYear, maxYear];
}

/**
 * Resolves the final ordered list of epoch slices shared identically between
 * `scripts/build-pmtiles.ts` (Z5–Z9 detail archives) and `scripts/pack-data.ts` (`public/data/epochs/*.json`):
 * 1. Keeps all curated epochs configured in `data/epochs.json`.
 * 2. Detects any polity/territory/extra-record year spans NOT covered by any configured epoch and
 *    automatically generates fixed-span temporal buckets (default 500 years).
 */
export function resolveEpochPartitions(
  allPolities: ImportedPolityRecord[],
  allTerritories: ImportedTerritoryRecord[],
  config: EpochsConfigFile,
  extraSpans: TemporalSpanSample[] = [],
): EpochSliceDefinition[] {
  const configured = config.epochs.slice();
  const span = config.autoBucketSpanYears ?? DEFAULT_AUTO_BUCKET_SPAN_YEARS;

  const isYearCoveredByConfigured = (y: number): boolean =>
    configured.some((ep) => y >= ep.minYear && y <= ep.maxYear);

  const autoBuckets = new Map<
    string,
    { minYear: number; maxYear: number; sumLon: number; sumLat: number; count: number }
  >();

  const registerSpan = (
    fromYear: number,
    toYear: number,
    lon?: number,
    lat?: number,
  ): void => {
    const [firstMin] = computeHistoricalBucketRange(fromYear, span);
    const [, lastMax] = computeHistoricalBucketRange(toYear, span);

    let cursor = firstMin;
    while (cursor <= lastMax) {
      const [bMin, bMax] = computeHistoricalBucketRange(cursor, span);
      const overlapStart = Math.max(fromYear, bMin);
      const overlapEnd = Math.min(toYear, bMax);
      const midYear = Math.round((overlapStart + overlapEnd) * 0.5) || 1;

      if (
        overlapStart <= overlapEnd &&
        (!isYearCoveredByConfigured(overlapStart) ||
          !isYearCoveredByConfigured(overlapEnd) ||
          !isYearCoveredByConfigured(midYear))
      ) {
        const key = `${bMin}:${bMax}`;
        let entry = autoBuckets.get(key);
        if (!entry) {
          entry = { minYear: bMin, maxYear: bMax, sumLon: 0, sumLat: 0, count: 0 };
          autoBuckets.set(key, entry);
        }
        if (typeof lon === 'number' && typeof lat === 'number') {
          entry.sumLon += lon;
          entry.sumLat += lat;
          entry.count++;
        }
      }

      const nextYear = bMax === -1 ? 1 : bMax + 1;
      if (nextYear <= cursor) break;
      cursor = nextYear;
    }
  };

  for (const p of allPolities) {
    registerSpan(p.startYear, p.endYear, p.capitalCoords?.[0], p.capitalCoords?.[1]);
  }
  for (const t of allTerritories) {
    const cx = t.approxBBox ? (t.approxBBox.minLon + t.approxBBox.maxLon) * 0.5 : undefined;
    const cy = t.approxBBox ? (t.approxBBox.minLat + t.approxBBox.maxLat) * 0.5 : undefined;
    registerSpan(t.validFrom, t.validTo, cx, cy);
  }
  for (const s of extraSpans) {
    if (Number.isFinite(s.fromYear) && Number.isFinite(s.toYear)) {
      registerSpan(
        Math.min(s.fromYear, s.toYear),
        Math.max(s.fromYear, s.toYear),
        s.lon,
        s.lat,
      );
    }
  }

  const generated: EpochSliceDefinition[] = [];
  const usedIds = new Set(configured.map((e) => e.id));
  for (const bucket of autoBuckets.values()) {
    const id = `epoch_${formatYearTag(bucket.minYear)}_${formatYearTag(bucket.maxYear)}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);
    const centerLon = bucket.count > 0 ? +(bucket.sumLon / bucket.count).toFixed(2) : 23.8;
    const centerLat = bucket.count > 0 ? +(bucket.sumLat / bucket.count).toFixed(2) : 37.6;
    generated.push({
      id,
      fileName: `atlas_detail_${id}_z5_z9.pmtiles`,
      labelEn: `${formatYearHumanEn(bucket.minYear)} – ${formatYearHumanEn(bucket.maxYear)}`,
      labelZh: `${formatYearHumanZh(bucket.minYear)} – ${formatYearHumanZh(bucket.maxYear)}`,
      minYear: bucket.minYear,
      maxYear: bucket.maxYear,
      center: [centerLon, centerLat, 5],
    });
  }

  return [...configured, ...generated].sort(
    (a, b) => a.minYear - b.minYear || a.maxYear - b.maxYear || a.id.localeCompare(b.id),
  );
}
