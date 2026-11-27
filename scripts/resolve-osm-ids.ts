import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { validateImportPayload } from '../src/shared/dataValidator';
import {
  AtlasImportBundle,
  GeoBBox,
  ImportedTerritoryRecord,
} from '../src/types/history';

export interface OsmAdminLookupQuery {
  modernAdminNameEn: string;
  approxBBox: GeoBBox;
  countryCode?: string;
  adminLevel?: number;
}

export interface OsmCandidateEvaluation {
  osmId: string;
  source: 'nominatim' | 'overpass';
  name: string;
  displayName?: string;
  adminLevel?: number;
  bbox?: GeoBBox;
  centroid?: [number, number];
  /** Great-circle Haversine distance (km) from candidate centroid to query.approxBBox centroid */
  centroidOffsetKm: number | null;
  /** Bounding-box Intersection-over-Union [0..1] against query.approxBBox */
  bboxIoU: number | null;
  /** Raw scoring points before normalization */
  rawScore: number;
  /** Normalized confidence score in [0, 1] */
  confidence: number;
  reasons: string[];
}

export interface OsmResolverOptions {
  fetchImpl?: typeof fetch;
  /** Delay between live Nominatim/Overpass HTTP calls (defaults to 1100ms per OSM Usage Policy) */
  rateLimitMs?: number;
  /** Re-resolve territories even when `osmIds` is already populated */
  force?: boolean;
  userAgent?: string;
  /** Minimum confidence in [0, 1] for automatic write-back (defaults to 0.78) */
  autoAcceptThreshold?: number;
  /** Optional interactive/custom review hook invoked when confidence < autoAcceptThreshold */
  onLowConfidenceReview?: (
    territory: ImportedTerritoryRecord,
    topCandidates: OsmCandidateEvaluation[],
  ) => Promise<string[] | null>;
}

export interface TerritoryOsmResolutionItem {
  id: string;
  modernAdminNameEn?: string;
  osmIds: string[];
  source: 'existing' | 'nominatim' | 'overpass' | 'needs_review' | 'unresolved';
  decision: 'existing' | 'auto_accepted' | 'manual_selected' | 'needs_review' | 'unresolved';
  confidence: number | null;
  topCandidates: OsmCandidateEvaluation[];
}

export interface BundleOsmResolutionReport {
  bundle: AtlasImportBundle;
  items: TerritoryOsmResolutionItem[];
  resolvedCount: number;
  skippedCount: number;
  needsReviewCount: number;
  needsReviewIds: string[];
  unresolvedIds: string[];
}

export const DEFAULT_AUTO_ACCEPT_THRESHOLD = 0.78;

const DEFAULT_USER_AGENT =
  'CivilizationEvolutionAtlas-OsmPostProcessor/2.0 (Historical GIS Confidence-Scored Administrative Resolver)';
const EARTH_RADIUS_KM = 6371;
const DEG2RAD = Math.PI / 180;

export function haversineKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * DEG2RAD;
  const dLon = (b[0] - a[0]) * DEG2RAD;
  const lat1 = a[1] * DEG2RAD;
  const lat2 = b[1] * DEG2RAD;
  const sinLat = Math.sin(dLat * 0.5);
  const sinLon = Math.sin(dLon * 0.5);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function bboxCentroid(box: GeoBBox): [number, number] {
  return [
    +((box.minLon + box.maxLon) * 0.5).toFixed(4),
    +((box.minLat + box.maxLat) * 0.5).toFixed(4),
  ];
}

function computeBBoxIoU(a: GeoBBox, b: GeoBBox): number {
  const interMinLon = Math.max(a.minLon, b.minLon);
  const interMaxLon = Math.min(a.maxLon, b.maxLon);
  const interMinLat = Math.max(a.minLat, b.minLat);
  const interMaxLat = Math.min(a.maxLat, b.maxLat);
  const interW = Math.max(0, interMaxLon - interMinLon);
  const interH = Math.max(0, interMaxLat - interMinLat);
  const interArea = interW * interH;
  const areaA = Math.max(0, a.maxLon - a.minLon) * Math.max(0, a.maxLat - a.minLat);
  const areaB = Math.max(0, b.maxLon - b.minLon) * Math.max(0, b.maxLat - b.minLat);
  const unionArea = areaA + areaB - interArea;
  if (unionArea <= 1e-10) return 0;
  return Math.max(0, Math.min(1, interArea / unionArea));
}

export function buildNominatimSearchUrl(query: OsmAdminLookupQuery): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query.modernAdminNameEn.trim(),
    // Nominatim viewbox order is: left(minLon),top(maxLat),right(maxLon),bottom(minLat)
    viewbox: `${query.approxBBox.minLon},${query.approxBBox.maxLat},${query.approxBBox.maxLon},${query.approxBBox.minLat}`,
    bounded: '1',
    addressdetails: '1',
    extratags: '1',
    limit: '10',
  });
  if (query.countryCode && /^[A-Za-z]{2}$/.test(query.countryCode.trim())) {
    params.set('countrycodes', query.countryCode.trim().toLowerCase());
  }
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`;
}

function escapeOverpassRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');
}

export function buildOverpassAdminQuery(query: OsmAdminLookupQuery): string {
  const { minLat, minLon, maxLat, maxLon } = query.approxBBox;
  const escaped = escapeOverpassRegex(query.modernAdminNameEn.trim());
  const levelFilter =
    typeof query.adminLevel === 'number' && Number.isInteger(query.adminLevel)
      ? `["admin_level"="${query.adminLevel}"]`
      : '';
  return [
    '[out:json][timeout:25];',
    '(',
    `  relation["boundary"="administrative"]${levelFilter}["name:en"~"^${escaped}$",i](${minLat},${minLon},${maxLat},${maxLon});`,
    `  relation["boundary"="administrative"]${levelFilter}["int_name"~"^${escaped}$",i](${minLat},${minLon},${maxLat},${maxLon});`,
    `  relation["boundary"="administrative"]${levelFilter}["name"~"${escaped}",i](${minLat},${minLon},${maxLat},${maxLon});`,
    ');',
    'out tags bb;',
  ].join('\n');
}

function bboxesIntersect(a: GeoBBox, b: GeoBBox, toleranceDeg = 0.35): boolean {
  return !(
    a.maxLon + toleranceDeg < b.minLon ||
    a.minLon - toleranceDeg > b.maxLon ||
    a.maxLat + toleranceDeg < b.minLat ||
    a.minLat - toleranceDeg > b.maxLat
  );
}

function parseNominatimBBox(rawBox: unknown): GeoBBox | null {
  if (!Array.isArray(rawBox) || rawBox.length !== 4) return null;
  // Nominatim boundingbox is [southLat, northLat, westLon, eastLon]
  const south = Number(rawBox[0]);
  const north = Number(rawBox[1]);
  const west = Number(rawBox[2]);
  const east = Number(rawBox[3]);
  if (![south, north, west, east].every((n) => Number.isFinite(n))) return null;
  return {
    minLon: west,
    minLat: south,
    maxLon: east,
    maxLat: north,
  };
}

function finalizeCandidateConfidences(
  candidates: OsmCandidateEvaluation[],
): OsmCandidateEvaluation[] {
  if (candidates.length === 0) return [];
  candidates.sort((a, b) => b.rawScore - a.rawScore);

  // Deduplicate by osmId keeping highest score
  const deduped: OsmCandidateEvaluation[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.osmId)) continue;
    seen.add(c.osmId);
    deduped.push(c);
  }

  // Apply ambiguity penalty to rank #1 when rank #2 has nearly identical score
  if (deduped.length >= 2) {
    const gap = deduped[0].rawScore - deduped[1].rawScore;
    if (gap < 10) {
      const ambiguityPenalty = +(((10 - gap) / 10) * 0.18).toFixed(3);
      deduped[0] = {
        ...deduped[0],
        confidence: +Math.max(0, deduped[0].confidence - ambiguityPenalty).toFixed(3),
        reasons: [
          ...deduped[0].reasons,
          `ambiguous_runner_up(${deduped[1].osmId}, gap=${gap.toFixed(1)})`,
        ],
      };
    }
  }

  return deduped;
}

function computeNormalizedConfidence(params: {
  isRelation: boolean;
  isAdminBoundary: boolean;
  nameMatch: 'exact' | 'partial' | 'none';
  adminLevelDiff: number | null;
  bboxIoU: number | null;
  centroidOffsetKm: number | null;
  queryDiagKm: number;
}): number {
  let conf = 0;
  conf += params.isRelation ? 0.24 : 0.08;
  conf += params.isAdminBoundary ? 0.20 : 0.02;

  if (params.nameMatch === 'exact') conf += 0.22;
  else if (params.nameMatch === 'partial') conf += 0.11;

  if (params.adminLevelDiff === null) {
    conf += 0.08;
  } else if (params.adminLevelDiff === 0) {
    conf += 0.14;
  } else if (params.adminLevelDiff === 1) {
    conf += 0.07;
  } else {
    conf -= Math.min(0.14, params.adminLevelDiff * 0.04);
  }

  if (params.bboxIoU !== null) {
    conf += Math.min(0.14, params.bboxIoU * 0.16);
  }

  if (params.centroidOffsetKm !== null) {
    const refKm = Math.max(40, params.queryDiagKm * 0.5);
    const ratio = params.centroidOffsetKm / refKm;
    if (ratio <= 0.35) {
      conf += 0.08;
    } else if (ratio <= 0.8) {
      conf += 0.03;
    } else {
      conf -= Math.min(0.28, (ratio - 0.8) * 0.16);
    }
  }

  return +Math.max(0, Math.min(1, conf)).toFixed(3);
}

/**
 * Evaluates Nominatim candidates and returns them sorted by confidence (highest first)
 * with Haversine centroid offset (km) and BBox IoU diagnostics.
 */
export function scoreNominatimCandidates(
  candidates: unknown[],
  query: OsmAdminLookupQuery,
): OsmCandidateEvaluation[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const targetLower = query.modernAdminNameEn.trim().toLowerCase();
  const queryCenter = bboxCentroid(query.approxBBox);
  const queryDiagKm = haversineKm(
    [query.approxBBox.minLon, query.approxBBox.minLat],
    [query.approxBBox.maxLon, query.approxBBox.maxLat],
  );
  const evaluated: OsmCandidateEvaluation[] = [];

  for (const raw of candidates) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Record<string, any>;
    const osmType = String(c.osm_type || '').toLowerCase();
    const osmNum = Number(c.osm_id);
    if ((osmType !== 'relation' && osmType !== 'way') || !Number.isInteger(osmNum) || osmNum <= 0) {
      continue;
    }

    const candBox = parseNominatimBBox(c.boundingbox);
    if (candBox && !bboxesIntersect(candBox, query.approxBBox)) {
      continue;
    }

    const reasons: string[] = [];
    let score = 0;
    const isRelation = osmType === 'relation';
    if (isRelation) {
      score += 50;
      reasons.push('relation');
    } else {
      score += 18;
      reasons.push('way');
    }

    const isBoundary = c.category === 'boundary' || c.class === 'boundary';
    const isAdmin = c.type === 'administrative';
    if (isBoundary) score += 35;
    if (isAdmin) score += 30;
    if (isBoundary && isAdmin) reasons.push('boundary=administrative');

    const rawLevel = Number(c.extratags?.admin_level ?? c.admin_level);
    const adminLevel = Number.isInteger(rawLevel) && rawLevel > 0 ? rawLevel : undefined;
    let adminLevelDiff: number | null = null;
    if (query.adminLevel !== undefined && adminLevel !== undefined) {
      adminLevelDiff = Math.abs(adminLevel - query.adminLevel);
      score += Math.max(0, 20 - adminLevelDiff * 6);
      reasons.push(`admin_level=${adminLevel}(target=${query.adminLevel})`);
    }

    const candName = String(c.name || '').trim();
    const displayName = typeof c.display_name === 'string' ? c.display_name.trim() : undefined;
    const nameLower = (candName || displayName || '').toLowerCase();
    let nameMatch: 'exact' | 'partial' | 'none' = 'none';
    if (nameLower === targetLower) {
      score += 25;
      nameMatch = 'exact';
      reasons.push('exact_name');
    } else if (nameLower.includes(targetLower)) {
      score += 12;
      nameMatch = 'partial';
      reasons.push('partial_name');
    }

    let centroid: [number, number] | undefined;
    let centroidOffsetKm: number | null = null;
    let bboxIoU: number | null = null;
    if (candBox) {
      centroid = bboxCentroid(candBox);
      centroidOffsetKm = +haversineKm(queryCenter, centroid).toFixed(1);
      bboxIoU = +computeBBoxIoU(query.approxBBox, candBox).toFixed(3);
      score += bboxIoU * 18;
      score -= Math.min(20, centroidOffsetKm / Math.max(25, queryDiagKm * 0.25));
      reasons.push(`iou=${bboxIoU}`, `offset=${centroidOffsetKm}km`);
    }

    if (typeof c.importance === 'number' && Number.isFinite(c.importance)) {
      score += c.importance * 10;
    }

    const confidence = computeNormalizedConfidence({
      isRelation,
      isAdminBoundary: isBoundary && isAdmin,
      nameMatch,
      adminLevelDiff,
      bboxIoU,
      centroidOffsetKm,
      queryDiagKm,
    });

    const prefix = isRelation ? 'R' : 'W';
    evaluated.push({
      osmId: `${prefix}${osmNum}`,
      source: 'nominatim',
      name: candName || displayName || `${prefix}${osmNum}`,
      ...(displayName ? { displayName } : {}),
      ...(adminLevel !== undefined ? { adminLevel } : {}),
      ...(candBox ? { bbox: candBox } : {}),
      ...(centroid ? { centroid } : {}),
      centroidOffsetKm,
      bboxIoU,
      rawScore: +score.toFixed(2),
      confidence,
      reasons,
    });
  }

  return finalizeCandidateConfidences(evaluated);
}

/**
 * Evaluates Overpass API candidates and returns them sorted by confidence (highest first)
 * with Haversine centroid offset (km) and BBox IoU diagnostics.
 */
export function scoreOverpassCandidates(
  elements: unknown[],
  query: OsmAdminLookupQuery,
): OsmCandidateEvaluation[] {
  if (!Array.isArray(elements) || elements.length === 0) return [];

  const targetLower = query.modernAdminNameEn.trim().toLowerCase();
  const queryCenter = bboxCentroid(query.approxBBox);
  const queryDiagKm = haversineKm(
    [query.approxBBox.minLon, query.approxBBox.minLat],
    [query.approxBBox.maxLon, query.approxBBox.maxLat],
  );
  const evaluated: OsmCandidateEvaluation[] = [];

  for (const raw of elements) {
    if (!raw || typeof raw !== 'object') continue;
    const el = raw as Record<string, any>;
    const elType = String(el.type || '').toLowerCase();
    const elId = Number(el.id);
    if ((elType !== 'relation' && elType !== 'way') || !Number.isInteger(elId) || elId <= 0) {
      continue;
    }

    let candBox: GeoBBox | undefined;
    if (el.bounds && typeof el.bounds === 'object') {
      const parsedBox: GeoBBox = {
        minLon: Number(el.bounds.minlon),
        minLat: Number(el.bounds.minlat),
        maxLon: Number(el.bounds.maxlon),
        maxLat: Number(el.bounds.maxlat),
      };
      if (
        [parsedBox.minLon, parsedBox.minLat, parsedBox.maxLon, parsedBox.maxLat].every(
          Number.isFinite,
        )
      ) {
        if (!bboxesIntersect(parsedBox, query.approxBBox)) {
          continue;
        }
        candBox = parsedBox;
      }
    }

    const tags = (el.tags && typeof el.tags === 'object' ? el.tags : {}) as Record<string, string>;
    const reasons: string[] = [];
    const isRelation = elType === 'relation';
    let score = isRelation ? 50 : 20;
    reasons.push(isRelation ? 'relation' : 'way');

    const isAdminBoundary = tags.boundary === 'administrative';
    if (isAdminBoundary) {
      score += 35;
      reasons.push('boundary=administrative');
    }

    const nameEn = (tags['name:en'] || tags.int_name || '').trim();
    const localName = (tags.name || '').trim();
    const nameEnLower = nameEn.toLowerCase();
    const localNameLower = localName.toLowerCase();
    let nameMatch: 'exact' | 'partial' | 'none' = 'none';
    if (nameEnLower === targetLower || localNameLower === targetLower) {
      score += 30;
      nameMatch = 'exact';
      reasons.push('exact_name');
    } else if (nameEnLower.includes(targetLower) || localNameLower.includes(targetLower)) {
      score += 15;
      nameMatch = 'partial';
      reasons.push('partial_name');
    }

    const rawLvl = Number(tags.admin_level);
    const adminLevel = Number.isInteger(rawLvl) && rawLvl > 0 ? rawLvl : undefined;
    let adminLevelDiff: number | null = null;
    if (query.adminLevel !== undefined && adminLevel !== undefined) {
      adminLevelDiff = Math.abs(adminLevel - query.adminLevel);
      score += Math.max(0, 20 - adminLevelDiff * 6);
      reasons.push(`admin_level=${adminLevel}(target=${query.adminLevel})`);
    }

    let centroid: [number, number] | undefined;
    let centroidOffsetKm: number | null = null;
    let bboxIoU: number | null = null;
    if (candBox) {
      centroid = bboxCentroid(candBox);
      centroidOffsetKm = +haversineKm(queryCenter, centroid).toFixed(1);
      bboxIoU = +computeBBoxIoU(query.approxBBox, candBox).toFixed(3);
      score += bboxIoU * 18;
      score -= Math.min(20, centroidOffsetKm / Math.max(25, queryDiagKm * 0.25));
      reasons.push(`iou=${bboxIoU}`, `offset=${centroidOffsetKm}km`);
    }

    const confidence = computeNormalizedConfidence({
      isRelation,
      isAdminBoundary,
      nameMatch,
      adminLevelDiff,
      bboxIoU,
      centroidOffsetKm,
      queryDiagKm,
    });

    const prefix = isRelation ? 'R' : 'W';
    evaluated.push({
      osmId: `${prefix}${elId}`,
      source: 'overpass',
      name: nameEn || localName || `${prefix}${elId}`,
      ...(localName && localName !== nameEn ? { displayName: `${nameEn} (${localName})` } : {}),
      ...(adminLevel !== undefined ? { adminLevel } : {}),
      ...(candBox ? { bbox: candBox } : {}),
      ...(centroid ? { centroid } : {}),
      centroidOffsetKm,
      bboxIoU,
      rawScore: +score.toFixed(2),
      confidence,
      reasons,
    });
  }

  return finalizeCandidateConfidences(evaluated);
}

export function selectBestNominatimCandidate(
  candidates: unknown[],
  query: OsmAdminLookupQuery,
): string[] {
  const scored = scoreNominatimCandidates(candidates, query);
  return scored.length > 0 ? [scored[0].osmId] : [];
}

export function selectBestOverpassCandidate(
  elements: unknown[],
  query: OsmAdminLookupQuery,
): string[] {
  const scored = scoreOverpassCandidates(elements, query);
  return scored.length > 0 ? [scored[0].osmId] : [];
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatLowConfidenceReviewTable(
  territory: ImportedTerritoryRecord,
  topCandidates: OsmCandidateEvaluation[],
): string {
  const lines: string[] = [
    `[NEEDS_REVIEW] ${territory.id} ("${territory.modernAdminNameEn || territory.nameZh}")`,
  ];
  topCandidates.slice(0, 3).forEach((c, idx) => {
    const pct = `${Math.round(c.confidence * 100)}%`;
    const offsetStr = c.centroidOffsetKm !== null ? `${c.centroidOffsetKm} km` : 'n/a';
    const iouStr = c.bboxIoU !== null ? c.bboxIoU.toFixed(2) : 'n/a';
    const lvlStr = c.adminLevel !== undefined ? `L${c.adminLevel}` : 'L?';
    lines.push(
      `  [${idx + 1}] ${c.osmId} | ${c.name} | ${lvlStr} | conf=${pct} | centroidOffset=${offsetStr} | bboxIoU=${iouStr} | src=${c.source}`,
    );
  });
  return lines.join('\n');
}

export async function resolveSingleTerritoryOsmIds(
  territory: ImportedTerritoryRecord,
  options: OsmResolverOptions = {},
): Promise<TerritoryOsmResolutionItem> {
  const {
    fetchImpl = fetch,
    force = false,
    userAgent = DEFAULT_USER_AGENT,
    autoAcceptThreshold = DEFAULT_AUTO_ACCEPT_THRESHOLD,
    onLowConfidenceReview,
  } = options;

  if (!force && Array.isArray(territory.osmIds) && territory.osmIds.length > 0) {
    return {
      id: territory.id,
      modernAdminNameEn: territory.modernAdminNameEn,
      osmIds: territory.osmIds,
      source: 'existing',
      decision: 'existing',
      confidence: 1,
      topCandidates: [],
    };
  }

  if (!territory.modernAdminNameEn || !territory.approxBBox) {
    return {
      id: territory.id,
      modernAdminNameEn: territory.modernAdminNameEn,
      osmIds: territory.osmIds || [],
      source: 'unresolved',
      decision: 'unresolved',
      confidence: null,
      topCandidates: [],
    };
  }

  const query: OsmAdminLookupQuery = {
    modernAdminNameEn: territory.modernAdminNameEn,
    approxBBox: territory.approxBBox,
    countryCode: territory.countryCode,
    adminLevel: territory.adminLevel,
  };

  let allCandidates: OsmCandidateEvaluation[] = [];

  // 1. Primary lookup via Nominatim Search API (bounded to approxBBox)
  try {
    const nominatimUrl = buildNominatimSearchUrl(query);
    const nomRes = await fetchImpl(nominatimUrl, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
    });
    if (nomRes.ok) {
      const candidates = (await nomRes.json()) as unknown[];
      allCandidates = scoreNominatimCandidates(candidates, query);
    }
  } catch {
    // Fall through to Overpass API
  }

  // 2. Fallback or supplementary lookup via Overpass API if Nominatim returned no high-confidence hit
  if (allCandidates.length === 0 || allCandidates[0].confidence < autoAcceptThreshold) {
    try {
      const overpassQuery = buildOverpassAdminQuery(query);
      const ovRes = await fetchImpl('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'User-Agent': userAgent,
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
      });
      if (ovRes.ok) {
        const ovData = (await ovRes.json()) as { elements?: unknown[] };
        const ovCandidates = scoreOverpassCandidates(ovData.elements || [], query);
        if (ovCandidates.length > 0) {
          allCandidates = finalizeCandidateConfidences([...allCandidates, ...ovCandidates]);
        }
      }
    } catch {
      // Retain any Nominatim candidates
    }
  }

  const top3 = allCandidates.slice(0, 3);
  if (top3.length === 0) {
    return {
      id: territory.id,
      modernAdminNameEn: territory.modernAdminNameEn,
      osmIds: territory.osmIds || [],
      source: 'unresolved',
      decision: 'unresolved',
      confidence: 0,
      topCandidates: [],
    };
  }

  const best = top3[0];
  if (best.confidence >= autoAcceptThreshold) {
    return {
      id: territory.id,
      modernAdminNameEn: territory.modernAdminNameEn,
      osmIds: [best.osmId],
      source: best.source,
      decision: 'auto_accepted',
      confidence: best.confidence,
      topCandidates: top3,
    };
  }

  // Low-confidence match -> interactive / manual review callback if provided
  if (onLowConfidenceReview) {
    const manualPick = await onLowConfidenceReview(territory, top3);
    if (manualPick && manualPick.length > 0) {
      const matchedCand = top3.find((c) => c.osmId === manualPick[0]);
      return {
        id: territory.id,
        modernAdminNameEn: territory.modernAdminNameEn,
        osmIds: manualPick,
        source: matchedCand?.source ?? best.source,
        decision: 'manual_selected',
        confidence: matchedCand?.confidence ?? best.confidence,
        topCandidates: top3,
      };
    }
  }

  return {
    id: territory.id,
    modernAdminNameEn: territory.modernAdminNameEn,
    osmIds: territory.osmIds || [],
    source: 'needs_review',
    decision: 'needs_review',
    confidence: best.confidence,
    topCandidates: top3,
  };
}

/**
 * Post-processes all `territories` inside an `AtlasImportBundle`, resolving
 * `modernAdminNameEn` + `approxBBox` into verified OpenStreetMap Relation/Way IDs (`R...` / `W...`)
 * with confidence scoring and Top-3 review output for ambiguous / low-confidence matches.
 */
export async function resolveTerritoriesInBundle(
  bundle: AtlasImportBundle,
  options: OsmResolverOptions = {},
): Promise<BundleOsmResolutionReport> {
  const rateLimitMs = options.rateLimitMs ?? 1100;
  const updatedTerritories: ImportedTerritoryRecord[] = [];
  const items: TerritoryOsmResolutionItem[] = [];
  let resolvedCount = 0;
  let skippedCount = 0;
  let needsReviewCount = 0;
  const needsReviewIds: string[] = [];
  const unresolvedIds: string[] = [];

  for (let i = 0; i < bundle.territories.length; i++) {
    const terr = bundle.territories[i];
    const needsNetwork =
      Boolean(options.force) || !Array.isArray(terr.osmIds) || terr.osmIds.length === 0;

    const item = await resolveSingleTerritoryOsmIds(terr, options);
    items.push(item);

    if (item.decision === 'existing') {
      skippedCount++;
      updatedTerritories.push(terr);
    } else if (item.decision === 'auto_accepted' || item.decision === 'manual_selected') {
      resolvedCount++;
      updatedTerritories.push({
        ...terr,
        osmIds: item.osmIds,
      });
    } else if (item.decision === 'needs_review') {
      needsReviewCount++;
      needsReviewIds.push(terr.id);
      updatedTerritories.push(terr);
    } else {
      unresolvedIds.push(terr.id);
      updatedTerritories.push(terr);
    }

    if (needsNetwork && i + 1 < bundle.territories.length) {
      await sleep(rateLimitMs);
    }
  }

  return {
    bundle: {
      ...bundle,
      territories: updatedTerritories,
    },
    items,
    resolvedCount,
    skippedCount,
    needsReviewCount,
    needsReviewIds,
    unresolvedIds,
  };
}

async function promptInteractiveCandidateSelection(
  territory: ImportedTerritoryRecord,
  topCandidates: OsmCandidateEvaluation[],
): Promise<string[] | null> {
  console.log('');
  console.log(formatLowConfidenceReviewTable(territory, topCandidates));

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise<string[] | null>((resolve) => {
    rl.question(
      '  Select candidate [1-3], enter comma-separated OSM IDs (e.g. R957707), or press Enter/s to skip: ',
      (answer) => {
        rl.close();
        const trimmed = answer.trim();
        if (!trimmed || trimmed.toLowerCase() === 's') {
          resolve(null);
          return;
        }
        const idxNum = Number(trimmed);
        if (Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= topCandidates.length) {
          resolve([topCandidates[idxNum - 1].osmId]);
          return;
        }
        const manualIds = trimmed
          .split(',')
          .map((x) => x.trim().toUpperCase())
          .filter((x) => /^[RW]\d+$/.test(x));
        resolve(manualIds.length > 0 ? manualIds : null);
      },
    );
  });
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(
      [
        'Usage: npx tsx scripts/resolve-osm-ids.ts <input-bundle.json> [options]',
        '',
        'Options:',
        '  --out <output.json>         Output file path (defaults to overwriting input)',
        '  --threshold <0..1>          Auto-accept confidence threshold (default: 0.78)',
        '  --interactive, -i           Prompt interactively to pick among Top-3 low-confidence candidates',
        '  --non-interactive           Never prompt; emit Top-3 review table & leave low-confidence IDs untouched',
        '  --review-out <report.json>  Write machine-readable Top-3 review candidates JSON report',
        '  --force                     Re-resolve territories even if osmIds are already populated',
        '  --dry-run                   Preview without writing output file',
        '',
        'Resolves territory records (modernAdminNameEn + approxBBox) into canonical OpenStreetMap',
        'Relation/Way IDs (R... / W...) with confidence scoring and Top-3 centroid-offset review.',
      ].join('\n'),
    );
    process.exit(0);
  }

  let inputPath = '';
  let outputPath = '';
  let reviewOutPath = '';
  let threshold = DEFAULT_AUTO_ACCEPT_THRESHOLD;
  let force = false;
  let dryRun = false;
  let interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--out' && args[i + 1]) {
      outputPath = args[++i];
    } else if (arg === '--review-out' && args[i + 1]) {
      reviewOutPath = args[++i];
    } else if (arg === '--threshold' && args[i + 1]) {
      const parsed = Number(args[++i]);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1) {
        threshold = parsed;
      }
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--interactive' || arg === '-i') {
      interactive = true;
    } else if (arg === '--non-interactive') {
      interactive = false;
    } else if (!arg.startsWith('--') && !inputPath) {
      inputPath = arg;
    }
  }

  if (!inputPath) {
    console.error('Error: Missing <input-bundle.json> path.');
    process.exit(1);
  }

  const absIn = path.resolve(process.cwd(), inputPath);
  const absOut = path.resolve(process.cwd(), outputPath || inputPath);
  if (!fs.existsSync(absIn)) {
    console.error(`Error: Input file does not exist: ${absIn}`);
    process.exit(1);
  }

  const rawJson = JSON.parse(fs.readFileSync(absIn, 'utf8'));
  const isStandaloneArray = Array.isArray(rawJson);
  const candidatePayload = isStandaloneArray
    ? { schemaVersion: '1.0.0', territories: rawJson }
    : rawJson;

  const initialValidation = validateImportPayload(candidatePayload, 'bundle', {
    allowMissingPolityId: isStandaloneArray,
    skipForeignKeyCheck: isStandaloneArray,
  });
  if (!initialValidation.valid) {
    console.error('Input JSON failed validation before OSM resolution:');
    for (const err of initialValidation.errors) {
      console.error(`  - ${err.path}: ${err.message}`);
    }
    process.exit(1);
  }

  const report = await resolveTerritoriesInBundle(initialValidation.normalized, {
    force,
    autoAcceptThreshold: threshold,
    ...(interactive ? { onLowConfidenceReview: promptInteractiveCandidateSelection } : {}),
  });

  for (const item of report.items) {
    const confLabel =
      item.confidence !== null ? ` (conf=${Math.round(item.confidence * 100)}%)` : '';
    if (item.decision === 'needs_review') {
      const terr = initialValidation.normalized.territories.find((t) => t.id === item.id);
      if (terr) {
        console.log(formatLowConfidenceReviewTable(terr, item.topCandidates));
      }
    } else {
      console.log(
        `[${item.decision.toUpperCase()}/${item.source.toUpperCase()}] ${item.id} (${
          item.modernAdminNameEn || 'n/a'
        })${confLabel} -> ${item.osmIds.join(', ') || 'UNRESOLVED'}`,
      );
    }
  }

  if (reviewOutPath) {
    const absReview = path.resolve(process.cwd(), reviewOutPath);
    const reviewItems = report.items.filter(
      (it) => it.decision === 'needs_review' || it.decision === 'unresolved',
    );
    fs.mkdirSync(path.dirname(absReview), { recursive: true });
    fs.writeFileSync(
      absReview,
      `${JSON.stringify({ threshold, generatedAt: new Date().toISOString(), reviewItems }, null, 2)}\n`,
      'utf8',
    );
    console.log(`Wrote review report (${reviewItems.length} item(s)) -> ${absReview}`);
  }

  if (!dryRun) {
    const outputData = isStandaloneArray ? report.bundle.territories : report.bundle;
    fs.writeFileSync(absOut, `${JSON.stringify(outputData, null, 2)}\n`, 'utf8');
    console.log(
      `Wrote ${absOut} (resolved: ${report.resolvedCount}, existing: ${report.skippedCount}, needs_review: ${report.needsReviewCount}, unresolved: ${report.unresolvedIds.length}).`,
    );
  } else {
    console.log(
      `Dry run complete (resolved: ${report.resolvedCount}, existing: ${report.skippedCount}, needs_review: ${report.needsReviewCount}, unresolved: ${report.unresolvedIds.length}).`,
    );
  }

  if (report.unresolvedIds.length > 0 || report.needsReviewIds.length > 0) {
    process.exitCode = 2;
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  void runCli();
}
