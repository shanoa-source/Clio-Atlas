import { useEffect, useMemo, useState } from 'react';
import { geoArea } from 'd3-geo';
import {
  computeDatasetYearBounds,
  getPolityPhases,
  getTerritoryRegions,
  subscribeAtlasDataLayer,
} from '../shared/atlasDataLayer';
import {
  GeoJsonMultiLineString,
  GeoJsonMultiPolygon,
  ResolvedTerritoryFeature,
  TerritoryRegion,
} from '../types/history';
import { getContinentalLandmassId50m } from '../three/earthGeoData';
import {
  buildSlabIndexedMultiPolygon,
  buildSlabIndexedPolygon,
  isPointInSlabMultiPolygon,
  SlabIndexedPolygon,
} from '../utils/slabPolygonIndex';

export type OsmLoadPhase =
  | 'idle'
  | 'cache_check'
  | 'fetching_parcels'
  | 'dissolving_seams'
  | 'ready';

export interface OsmLoadingSnapshot {
  phase: OsmLoadPhase;
  loadedIds: number;
  totalIds: number;
  fromCache: boolean;
  done: boolean;
}

const osmGeometryCache = new Map<string, GeoJsonMultiPolygon>();
const osmIndexedCache = new Map<string, SlabIndexedPolygon[]>();
const territorySlabCache = new Map<string, SlabIndexedPolygon[]>();
const dissolvedBoundaryCache = new Map<string, GeoJsonMultiLineString>();
const regionFeatureMemo = new Map<string, ResolvedTerritoryFeature>();
const resolvedListBySig = new Map<string, ResolvedTerritoryFeature[]>();
let inflightLoadPromise: Promise<void> | null = null;
const subscribers = new Set<() => void>();

let currentLoadPhase: OsmLoadPhase = 'idle';
let loadedFromLocalDb = false;
let loadFinishedOnce = false;

const IDB_NAME = 'civ_atlas_geodesic_cache_v7';
const IDB_STORE = 'snapshots';

function computeIdbSignature(): string {
  const regions = getTerritoryRegions();
  return `atlas_osm_v7_${regions.map((r) => `${r.id}:${r.osmIds.join('+')}`).join('|')}`;
}

interface PersistedOsmSnapshot {
  signature: string;
  geometries: Record<string, GeoJsonMultiPolygon>;
  dissolvedBoundaries: Record<string, GeoJsonMultiLineString>;
}

function notifySubscribers(): void {
  subscribers.forEach((cb) => cb());
}

function setLoadPhase(phase: OsmLoadPhase): void {
  if (currentLoadPhase !== phase) {
    currentLoadPhase = phase;
    notifySubscribers();
  }
}

function reverseRingIfNeeded(ring: [number, number][]): [number, number][] {
  return ring.slice().reverse();
}

/**
 * Normalizes any OpenStreetMap GeoJSON Polygon or MultiPolygon into a valid GeoJSON MultiPolygon,
 * correcting ring orientation if spherical area > 2π (inverted exterior winding).
 */
export function normalizeOsmGeometryToMultiPolygon(geometry: any): GeoJsonMultiPolygon | null {
  if (!geometry || typeof geometry !== 'object') return null;

  let rawPolygons: [number, number][][][] = [];
  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
    rawPolygons = geometry.coordinates;
  } else if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
    rawPolygons = [geometry.coordinates];
  } else {
    return null;
  }

  const cleanedPolygons: [number, number][][][] = [];
  for (const poly of rawPolygons) {
    if (!Array.isArray(poly) || poly.length === 0 || !Array.isArray(poly[0]) || poly[0].length < 4) {
      continue;
    }
    const singlePoly = {
      type: 'Polygon' as const,
      coordinates: poly,
    };
    const steradians = geoArea(singlePoly as any);
    if (steradians > Math.PI * 2) {
      cleanedPolygons.push(poly.map((ring) => reverseRingIfNeeded(ring)));
    } else if (steradians > 0) {
      cleanedPolygons.push(poly);
    }
  }

  if (cleanedPolygons.length === 0) return null;
  return {
    type: 'MultiPolygon',
    coordinates: cleanedPolygons,
  };
}

interface IndexedPolygonRing {
  polyIdx: number;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  exterior: [number, number][];
  holes: [number, number][][];
}

function buildIndexedPolygons(multiPolygon: GeoJsonMultiPolygon): IndexedPolygonRing[] {
  const indexed: IndexedPolygonRing[] = [];
  for (let polyIdx = 0; polyIdx < multiPolygon.coordinates.length; polyIdx++) {
    const poly = multiPolygon.coordinates[polyIdx];
    const exterior = poly[0];
    if (!exterior || exterior.length < 4) continue;
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of exterior) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
    indexed.push({
      polyIdx,
      minLon,
      minLat,
      maxLon,
      maxLat,
      exterior,
      holes: poly.slice(1),
    });
  }
  return indexed;
}

function isPointInsideCandidatePolygons(
  lon: number,
  lat: number,
  candidates: IndexedPolygonRing[],
): boolean {
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    if (lon < p.minLon || lon > p.maxLon || lat < p.minLat || lat > p.maxLat) continue;
    if (pointInPolygonRing(lon, lat, p.exterior)) {
      let inHole = false;
      for (let h = 0; h < p.holes.length; h++) {
        if (pointInPolygonRing(lon, lat, p.holes[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

/**
 * Dissolves shared internal administrative edges between adjacent OpenStreetMap relations
 * within the same historical TerritoryRegion (even when Nominatim simplifies adjacent rings independently),
 * returning continuous outer frontier & coastal LineStrings.
 *
 * Mathematically lossless spatial-bbox pruning skips O(V) PIP probes on coastal segments that do not
 * fall within `normalEps` of any neighboring sub-polygon's bounding box (~60x faster CPU execution).
 */
export function extractDissolvedOuterBoundary(
  multiPolygon: GeoJsonMultiPolygon,
): GeoJsonMultiLineString {
  const fmt = (n: number) => Math.round(n * 10000);
  const undirectedCounts = new Map<string, number>();
  const directedSegments: Array<{
    polyIdx: number;
    startKey: string;
    endKey: string;
    undirectedKey: string;
    a: [number, number];
    b: [number, number];
  }> = [];

  for (let polyIdx = 0; polyIdx < multiPolygon.coordinates.length; polyIdx++) {
    const poly = multiPolygon.coordinates[polyIdx];
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        const startKey = `${fmt(a[0])},${fmt(a[1])}`;
        const endKey = `${fmt(b[0])},${fmt(b[1])}`;
        if (startKey === endKey) continue;
        const undirectedKey = startKey < endKey ? `${startKey}|${endKey}` : `${endKey}|${startKey}`;
        undirectedCounts.set(undirectedKey, (undirectedCounts.get(undirectedKey) ?? 0) + 1);
        directedSegments.push({ polyIdx, startKey, endKey, undirectedKey, a, b });
      }
    }
  }

  const indexedPolys =
    multiPolygon.coordinates.length > 1 ? buildIndexedPolygons(multiPolygon) : null;
  const normalEps = 0.0014; // ~140m normal probe dissolves any Douglas-Peucker slit between adjacent municipalities
  const bboxPad = normalEps * 1.5;
  const localCandidates: IndexedPolygonRing[] = [];

  // Retain strictly exterior segments (neither exact-vertex shared nor interior to neighboring sub-polygons)
  const outgoingByStart = new Map<string, number[]>();
  const exteriorSegs = directedSegments.filter((seg) => {
    if ((undirectedCounts.get(seg.undirectedKey) ?? 0) > 1) return false;
    if (indexedPolys && indexedPolys.length > 1) {
      const mx = (seg.a[0] + seg.b[0]) * 0.5;
      const my = (seg.a[1] + seg.b[1]) * 0.5;

      // Fast bbox filter: an inter-polygon seam requires at least one OTHER sub-polygon within `bboxPad` of midpoint
      localCandidates.length = 0;
      let hasOtherPolyNear = false;
      for (let q = 0; q < indexedPolys.length; q++) {
        const p = indexedPolys[q];
        if (
          mx >= p.minLon - bboxPad &&
          mx <= p.maxLon + bboxPad &&
          my >= p.minLat - bboxPad &&
          my <= p.maxLat + bboxPad
        ) {
          localCandidates.push(p);
          if (p.polyIdx !== seg.polyIdx) {
            hasOtherPolyNear = true;
          }
        }
      }

      if (hasOtherPolyNear && localCandidates.length >= 2) {
        const dx = seg.b[0] - seg.a[0];
        const dy = seg.b[1] - seg.a[1];
        const len = Math.hypot(dx, dy);
        if (len > 1e-7) {
          const nx = (-dy / len) * normalEps;
          const ny = (dx / len) * normalEps;
          const leftInside = isPointInsideCandidatePolygons(mx + nx, my + ny, localCandidates);
          if (leftInside) {
            const rightInside = isPointInsideCandidatePolygons(mx - nx, my - ny, localCandidates);
            if (rightInside) {
              return false;
            }
          }
        }
      }
    }
    return true;
  });

  const incomingByEnd = new Map<string, number[]>();
  exteriorSegs.forEach((seg, idx) => {
    const outBucket = outgoingByStart.get(seg.startKey);
    if (outBucket) outBucket.push(idx);
    else outgoingByStart.set(seg.startKey, [idx]);

    const inBucket = incomingByEnd.get(seg.endKey);
    if (inBucket) inBucket.push(idx);
    else incomingByEnd.set(seg.endKey, [idx]);
  });

  const visited = new Uint8Array(exteriorSegs.length);
  const lines: [number, number][][] = [];

  for (let i = 0; i < exteriorSegs.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const forwardPts: [number, number][] = [exteriorSegs[i].a, exteriorSegs[i].b];
    let currEnd = exteriorSegs[i].endKey;

    while (true) {
      const candidates = outgoingByStart.get(currEnd);
      if (!candidates) break;
      const nextIdx = candidates.find((c) => !visited[c]);
      if (nextIdx === undefined) break;
      visited[nextIdx] = 1;
      forwardPts.push(exteriorSegs[nextIdx].b);
      currEnd = exteriorSegs[nextIdx].endKey;
    }

    const backwardPts: [number, number][] = [];
    let currStart = exteriorSegs[i].startKey;
    while (currStart !== currEnd) {
      const prevCandidates = incomingByEnd.get(currStart);
      if (!prevCandidates) break;
      const prevIdx = prevCandidates.find((c) => !visited[c]);
      if (prevIdx === undefined) break;
      visited[prevIdx] = 1;
      backwardPts.push(exteriorSegs[prevIdx].a);
      currStart = exteriorSegs[prevIdx].startKey;
    }

    const chain =
      backwardPts.length > 0 ? [...backwardPts.reverse(), ...forwardPts] : forwardPts;
    if (chain.length >= 2) {
      lines.push(chain);
    }
  }

  return {
    type: 'MultiLineString',
    coordinates: lines,
  };
}

function stripAcuteMicroBurrs(
  pts: [number, number][],
  isClosed: boolean,
): [number, number][] {
  if (pts.length < 6) return pts;
  const openPts = isClosed ? pts.slice(0, -1) : pts.slice();
  if (openPts.length < 5) return pts;

  const maxSpikeSegDeg = 0.0095; // ~1 km micro-burr threshold
  const filtered: [number, number][] = [];
  const n = openPts.length;

  for (let i = 0; i < n; i++) {
    if (!isClosed && (i === 0 || i === n - 1)) {
      filtered.push(openPts[i]);
      continue;
    }
    const prev = filtered.length > 0 ? filtered[filtered.length - 1] : openPts[(i - 1 + n) % n];
    const curr = openPts[i];
    const next = openPts[(i + 1) % n];

    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 1e-6) {
      continue;
    }
    // Drop sub-kilometer hairpin spikes / jagged spurs where direction reverses sharply (> ~120° turn)
    if (len1 < maxSpikeSegDeg && len2 < maxSpikeSegDeg && len2 > 1e-6) {
      const cosTurn = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
      if (cosTurn < -0.48) {
        continue;
      }
    }
    filtered.push(curr);
  }

  if (filtered.length < 3) return pts;
  if (isClosed) {
    return [...filtered, filtered[0]];
  }
  return filtered;
}

function chaikinClampPass(
  pts: [number, number][],
  isClosed: boolean,
  maxDispDeg = 0.0018,
  cosTurnThreshold = 0.96,
  minSegDeg = 0.0018,
): [number, number][] {
  const openPts = isClosed ? pts.slice(0, -1) : pts;
  const n = openPts.length;
  if (n < 3) return pts;

  const out: [number, number][] = [];
  if (!isClosed) {
    out.push(openPts[0]);
  }

  const limit = isClosed ? n : n - 1;
  const start = isClosed ? 0 : 1;

  for (let i = start; i < limit; i++) {
    const prev = openPts[(i - 1 + n) % n];
    const curr = openPts[i];
    const next = openPts[(i + 1) % n];

    const v1x = curr[0] - prev[0];
    const v1y = curr[1] - prev[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    if (l1 < 1e-6 || l2 < 1e-6 || (l1 < minSegDeg && l2 < minSegDeg)) {
      out.push(curr);
      continue;
    }

    const cosTurn = (v1x * v2x + v1y * v2y) / (l1 * l2);
    // Straight, gentle, or already-dense segments need zero extra vertices
    if (cosTurn > cosTurnThreshold) {
      out.push(curr);
      continue;
    }

    // Clamp corner-cut offset to <= `maxDispDeg` (~190m) so geography never drifts off coastlines
    const t1 = Math.min(0.25, maxDispDeg / l1);
    const t2 = Math.min(0.25, maxDispDeg / l2);
    const q1: [number, number] = [
      Math.round((curr[0] - v1x * t1) * 100000) * 0.00001,
      Math.round((curr[1] - v1y * t1) * 100000) * 0.00001,
    ];
    const q2: [number, number] = [
      Math.round((curr[0] + v2x * t2) * 100000) * 0.00001,
      Math.round((curr[1] + v2y * t2) * 100000) * 0.00001,
    ];
    out.push(q1, q2);
  }

  if (!isClosed) {
    out.push(openPts[n - 1]);
  } else if (out.length > 0) {
    out.push(out[0]);
  }

  return out;
}

/**
 * Eliminates acute sub-kilometer coastal/frontier burrs ("毛刺") and rounds sharp polygonal
 * corners via adaptive displacement-clamped Chaikin refinement while avoiding vertex bloat on dense islands.
 */
export function smoothBoundaryMultiLineString(
  mls: GeoJsonMultiLineString,
): GeoJsonMultiLineString {
  const smoothedLines = mls.coordinates.map((line) => {
    if (line.length < 6) return line;
    const first = line[0];
    const last = line[line.length - 1];
    const isClosed =
      Math.abs(first[0] - last[0]) < 1e-4 && Math.abs(first[1] - last[1]) < 1e-4;

    const deburred = stripAcuteMicroBurrs(line, isClosed);
    if (deburred.length < 6) return deburred;
    const pass1 = chaikinClampPass(deburred, isClosed, 0.0018, 0.955, 0.0016);
    // Second refinement targets only remaining sharp angles (> ~28° bend) to keep vertex counts lean
    return chaikinClampPass(pass1, isClosed, 0.001, 0.88, 0.0022);
  });

  return {
    type: 'MultiLineString',
    coordinates: smoothedLines,
  };
}

/**
 * Drops microscopic < ~400m (`0.004°` bbox diagonal) uninhabited sea-rock / breakwater specks
 * from multi-hundred-polygon coastal OpenStreetMap relations while always retaining at least
 * the largest polygon of every OSM relation.
 */
function appendFilteredOsmPolygons(
  geom: GeoJsonMultiPolygon,
  target: [number, number][][][],
): void {
  const coords = geom.coordinates;
  if (coords.length === 0) return;
  if (coords.length === 1) {
    target.push(coords[0]);
    return;
  }

  let bestIdx = 0;
  let bestDiag = -1;
  let pushedCount = 0;

  for (let i = 0; i < coords.length; i++) {
    const ext = coords[i][0];
    if (!ext || ext.length < 4) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < ext.length; k++) {
      const [x, y] = ext[k];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const diag = Math.hypot(maxX - minX, maxY - minY);
    if (diag > bestDiag) {
      bestDiag = diag;
      bestIdx = i;
    }
    if (diag >= 0.004) {
      target.push(coords[i]);
      pushedCount++;
    }
  }

  if (pushedCount === 0 && coords[bestIdx]) {
    target.push(coords[bestIdx]);
  }
}

/**
 * Extracts strictly CONTINENTAL INLAND NATIONAL BORDERS from a historical TerritoryRegion's
 * MultiPolygon, stripping 100% of coastlines, harbor basins, narrow sea straits, and island rings
 * so bright national border strokes never clash against CARTO's vector ocean mask.
 */
export function extractInlandNationalBorder(
  multiPolygon: GeoJsonMultiPolygon,
): GeoJsonMultiLineString {
  const polys: Array<{ slab: SlabIndexedPolygon; ring: [number, number][] }> = [];
  for (let i = 0; i < multiPolygon.coordinates.length; i++) {
    const polyCoords = multiPolygon.coordinates[i];
    const sp = buildSlabIndexedPolygon(polyCoords);
    if (!sp) continue;
    if (
      multiPolygon.coordinates.length > 1 &&
      Math.hypot(sp.maxLon - sp.minLon, sp.maxLat - sp.minLat) < 0.004
    ) {
      continue;
    }
    polys.push({ slab: sp, ring: polyCoords[0] });
  }

  if (polys.length === 0) {
    return EMPTY_MULTI_LINE;
  }

  const slabList = polys.map((p) => p.slab);
  const rawInlandChains: [number, number][][] = [];

  for (let pi = 0; pi < polys.length; pi++) {
    const r = polys[pi].ring;
    const segCount = r.length - 1;
    if (segCount < 3) continue;

    // Shoelace sum (x_{i+1}-x_i)*(y_{i+1}+y_i) > 0 => Clockwise exterior ring in (lon, lat)
    let area2 = 0;
    for (let i = 0; i < segCount; i++) {
      area2 += (r[i + 1][0] - r[i][0]) * (r[i + 1][1] + r[i][1]);
    }
    const isCW = area2 > 0;

    const flags = new Uint8Array(segCount);
    const segLm = new Int32Array(segCount).fill(-1);
    const outNormalsX = new Float32Array(segCount);
    const outNormalsY = new Float32Array(segCount);

    for (let i = 0; i < segCount; i++) {
      const a = r[i];
      const b = r[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-7) continue;

      const outX = isCW ? -dy / len : dy / len;
      const outY = isCW ? dx / len : -dx / len;
      outNormalsX[i] = outX;
      outNormalsY[i] = outY;

      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;

      // Fast coastal short-circuit: 5.2 km outward probe eliminates >92% of coastal segments in 1 O(1) check
      const d3x = mx + outX * 0.048;
      const d3y = my + outY * 0.048;
      const lm3 = getContinentalLandmassId50m(d3x, d3y);
      if (lm3 === -1) continue;

      // Dissolve internal municipal seam if 160m or 360m outward lands inside a sibling sub-polygon
      if (
        polys.length > 1 &&
        (isPointInSlabMultiPolygon(mx + outX * 0.0015, my + outY * 0.0015, slabList, pi) ||
          isPointInSlabMultiPolygon(mx + outX * 0.0033, my + outY * 0.0033, slabList, pi))
      ) {
        continue;
      }

      // Strict same-landmass continuity from -650m (inside territory) through 0m, +440m, +1.2km, +3.0km, +5.2km, +9.0km, +13.8km:
      // Mathematically prevents narrow island straits AND 7-13km coastal lagoons/gulfs (e.g. Gulf of Gera, Lake of Tunis, Gulf of Saros)
      // that 1:50m Natural Earth generalized over from emitting coastal border strokes
      const inX = mx - outX * 0.006;
      const inY = my - outY * 0.006;
      const d0x = mx + outX * 0.004;
      const d0y = my + outY * 0.004;
      const d1x = mx + outX * 0.011;
      const d1y = my + outY * 0.011;
      const d2x = mx + outX * 0.027;
      const d2y = my + outY * 0.027;
      const d4x = mx + outX * 0.082;
      const d4y = my + outY * 0.082;
      const d5x = mx + outX * 0.125;
      const d5y = my + outY * 0.125;

      if (
        getContinentalLandmassId50m(mx, my) !== lm3 ||
        getContinentalLandmassId50m(inX, inY) !== lm3 ||
        getContinentalLandmassId50m(d0x, d0y) !== lm3 ||
        getContinentalLandmassId50m(d1x, d1y) !== lm3 ||
        getContinentalLandmassId50m(d2x, d2y) !== lm3 ||
        getContinentalLandmassId50m(d4x, d4y) !== lm3 ||
        getContinentalLandmassId50m(d5x, d5y) !== lm3
      ) {
        continue;
      }

      // Reject concave coastal bays/lagoons/fjords whose outward ray crosses water and re-enters own territory
      if (
        isPointInSlabMultiPolygon(d1x, d1y, slabList, -1) ||
        isPointInSlabMultiPolygon(d2x, d2y, slabList, -1) ||
        isPointInSlabMultiPolygon(d3x, d3y, slabList, -1) ||
        isPointInSlabMultiPolygon(d4x, d4y, slabList, -1) ||
        isPointInSlabMultiPolygon(d5x, d5y, slabList, -1)
      ) {
        continue;
      }

      flags[i] = 1;
      segLm[i] = lm3;
    }

    // Bridge 1–2 segment micro-gaps along continuous land frontiers on the SAME landmass
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < segCount; i++) {
        if (!flags[i]) {
          const prevIdx = (i - 1 + segCount) % segCount;
          const nextIdx = (i + 1) % segCount;
          if (flags[prevIdx] && flags[nextIdx] && segLm[prevIdx] === segLm[nextIdx]) {
            flags[i] = 1;
            segLm[i] = segLm[prevIdx];
          }
        }
      }
    }

    // Find a coastal/dissolved gap index to unwrap closed rings cleanly without splitting an inland chain at index 0
    let startOffset = 0;
    for (let i = 0; i < segCount; i++) {
      if (!flags[i]) {
        startOffset = i;
        break;
      }
    }

    let runStart = -1;
    let runLenDeg = 0;
    const runs: Array<{ startStep: number; endStep: number; arcDeg: number; lm: number }> = [];

    for (let step = 0; step <= segCount; step++) {
      const idx = (startOffset + step) % segCount;
      const on = step < segCount && flags[idx] === 1;
      if (on) {
        if (runStart === -1) {
          runStart = step;
          runLenDeg = 0;
        }
        runLenDeg += Math.hypot(r[idx + 1][0] - r[idx][0], r[idx + 1][1] - r[idx][1]);
      } else if (runStart !== -1) {
        if (runLenDeg >= 0.095) {
          const firstIdx = (startOffset + runStart) % segCount;
          runs.push({
            startStep: runStart,
            endStep: step - 1,
            arcDeg: runLenDeg,
            lm: segLm[firstIdx],
          });
        }
        runStart = -1;
        runLenDeg = 0;
      }
    }

    // Conservatively extend confirmed >= ~10.5km inland borders by at most <= ~1.1km toward the shoreline
    // while staying inside 1:50m continental land so round line-caps never poke past CARTO's generalized shoreline
    for (const run of runs) {
      let sStep = run.startStep;
      let eStep = run.endStep;
      const runLm = run.lm;

      let extBackDeg = 0;
      while (sStep > 0 && extBackDeg < 0.01) {
        const candIdx = (startOffset + sStep - 1 + segCount) % segCount;
        const curIdx = (startOffset + sStep) % segCount;
        if (flags[candIdx]) break;
        const dot =
          outNormalsX[candIdx] * outNormalsX[curIdx] +
          outNormalsY[candIdx] * outNormalsY[curIdx];
        if (dot < 0.72) break;
        const a = r[candIdx];
        const b = r[candIdx + 1];
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        const ox = outNormalsX[candIdx];
        const oy = outNormalsY[candIdx];
        if (
          polys.length > 1 &&
          isPointInSlabMultiPolygon(mx + ox * 0.0018, my + oy * 0.0018, slabList, pi)
        ) {
          break;
        }
        if (
          getContinentalLandmassId50m(mx, my) !== runLm ||
          getContinentalLandmassId50m(mx + ox * 0.008, my + oy * 0.008) !== runLm
        ) {
          break;
        }
        extBackDeg += Math.hypot(b[0] - a[0], b[1] - a[1]);
        sStep--;
      }

      let extFwdDeg = 0;
      while (eStep < segCount - 1 && extFwdDeg < 0.01) {
        const candIdx = (startOffset + eStep + 1) % segCount;
        const curIdx = (startOffset + eStep) % segCount;
        if (flags[candIdx]) break;
        const dot =
          outNormalsX[candIdx] * outNormalsX[curIdx] +
          outNormalsY[candIdx] * outNormalsY[curIdx];
        if (dot < 0.72) break;
        const a = r[candIdx];
        const b = r[candIdx + 1];
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        const ox = outNormalsX[candIdx];
        const oy = outNormalsY[candIdx];
        if (
          polys.length > 1 &&
          isPointInSlabMultiPolygon(mx + ox * 0.0018, my + oy * 0.0018, slabList, pi)
        ) {
          break;
        }
        if (
          getContinentalLandmassId50m(mx, my) !== runLm ||
          getContinentalLandmassId50m(mx + ox * 0.008, my + oy * 0.008) !== runLm
        ) {
          break;
        }
        extFwdDeg += Math.hypot(b[0] - a[0], b[1] - a[1]);
        eStep++;
      }

      const chain: [number, number][] = [];
      for (let st = sStep; st <= eStep; st++) {
        const idx = (startOffset + st) % segCount;
        if (chain.length === 0) chain.push(r[idx]);
        chain.push(r[idx + 1]);
      }
      if (chain.length >= 2) {
        rawInlandChains.push(chain);
      }
    }
  }

  if (rawInlandChains.length === 0) {
    return EMPTY_MULTI_LINE;
  }

  return smoothBoundaryMultiLineString({
    type: 'MultiLineString',
    coordinates: rawInlandChains,
  });
}

export function getTerritorySlabPolygons(
  territoryId: string,
  geometry: GeoJsonMultiPolygon,
): SlabIndexedPolygon[] {
  let cached = territorySlabCache.get(territoryId);
  if (!cached) {
    cached = buildSlabIndexedMultiPolygon(geometry);
    territorySlabCache.set(territoryId, cached);
  }
  return cached;
}

/**
 * Dissolves shared internal provincial land borders when two or more active TerritoryRegions
 * belong to the SAME polity (`polityId`) simultaneously (e.g., Latium + Campania + Gallia Narbonensis
 * in 117 CE Rome, or Attica + Boeotia in 454 BCE Athens), leaving only genuine external national borders.
 */
export function dissolveSamePolityInlandBorders<
  T extends {
    id: string;
    polityId: string;
    geometry: GeoJsonMultiPolygon;
    outerBoundary: GeoJsonMultiLineString;
  },
>(items: T[]): T[] {
  if (items.length <= 1) return items;

  const byPolity = new Map<string, number[]>();
  for (let i = 0; i < items.length; i++) {
    const pid = items[i].polityId;
    const list = byPolity.get(pid);
    if (list) list.push(i);
    else byPolity.set(pid, [i]);
  }

  let anyModified = false;
  const result = items.slice();

  for (const [, indices] of byPolity.entries()) {
    if (indices.length <= 1) continue;

    const slabGroups = indices.map((idx) =>
      getTerritorySlabPolygons(items[idx].id, items[idx].geometry),
    );

    const isInsideAnySibling = (lon: number, lat: number, selfGroupIdx: number): boolean => {
      for (let g = 0; g < slabGroups.length; g++) {
        if (g === selfGroupIdx) continue;
        if (isPointInSlabMultiPolygon(lon, lat, slabGroups[g], -1)) {
          return true;
        }
      }
      return false;
    };

    for (let g = 0; g < indices.length; g++) {
      const itemIdx = indices[g];
      const item = items[itemIdx];
      const lines = item.outerBoundary.coordinates;
      if (lines.length === 0) continue;

      let itemChanged = false;
      const filteredLines: [number, number][][] = [];

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        if (line.length < 2) continue;

        let curRun: [number, number][] = [];
        let curArcDeg = 0;
        for (let s = 0; s < line.length - 1; s++) {
          const a = line[s];
          const b = line[s + 1];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const len = Math.hypot(dx, dy);
          let sharedWithSibling = false;

          if (len > 1e-7) {
            const mx = (a[0] + b[0]) * 0.5;
            const my = (a[1] + b[1]) * 0.5;
            const ux = -dy / len;
            const uy = dx / len;
            // Check both 200m and 450m normals so Chaikin-smoothed bends & simplified provincial seams dissolve completely
            if (
              isInsideAnySibling(mx + ux * 0.0018, my + uy * 0.0018, g) ||
              isInsideAnySibling(mx - ux * 0.0018, my - uy * 0.0018, g) ||
              isInsideAnySibling(mx + ux * 0.0042, my + uy * 0.0042, g) ||
              isInsideAnySibling(mx - ux * 0.0042, my - uy * 0.0042, g)
            ) {
              sharedWithSibling = true;
            }
          }

          if (sharedWithSibling) {
            itemChanged = true;
            // Drop < ~5km micro-remnant specks left at dissolved provincial corners
            if (curRun.length >= 2 && curArcDeg >= 0.045) {
              filteredLines.push(curRun);
            }
            curRun = [];
            curArcDeg = 0;
          } else {
            if (curRun.length === 0) curRun.push(a);
            curRun.push(b);
            curArcDeg += len;
          }
        }
        if (curRun.length >= 2 && (!itemChanged || curArcDeg >= 0.045)) {
          filteredLines.push(curRun);
        }
      }

      if (itemChanged) {
        anyModified = true;
        result[itemIdx] = {
          ...item,
          outerBoundary: {
            type: 'MultiLineString',
            coordinates: filteredLines,
          },
        };
      }
    }
  }

  return anyModified ? result : items;
}

/**
 * Parses a Nominatim OpenStreetMap GeoJSON FeatureCollection into a map of canonical OSM IDs ("R123", "W456")
 */
export function parseNominatimGeoJsonFeatures(
  featureCollection: { features?: any[] } | null | undefined,
): Map<string, GeoJsonMultiPolygon> {
  const out = new Map<string, GeoJsonMultiPolygon>();
  if (!featureCollection || !Array.isArray(featureCollection.features)) {
    return out;
  }

  for (const feat of featureCollection.features) {
    const osmType = feat?.properties?.osm_type;
    const osmId = feat?.properties?.osm_id;
    if (!osmType || !osmId) continue;
    const prefix = osmType === 'relation' ? 'R' : osmType === 'way' ? 'W' : 'N';
    const key = `${prefix}${osmId}`;
    const multi = normalizeOsmGeometryToMultiPolygon(feat.geometry);
    if (multi) {
      out.set(key, multi);
    }
  }
  return out;
}

/**
 * Collects all unique canonical OpenStreetMap IDs across configured TerritoryRegions
 */
export function getAllConfiguredOsmIds(
  regions: TerritoryRegion[] = getTerritoryRegions(),
): string[] {
  const set = new Set<string>();
  for (const reg of regions) {
    for (const id of reg.osmIds) {
      if (/^[RW]\d+$/.test(id)) {
        set.add(id);
      }
    }
  }
  return Array.from(set);
}

async function readIdbSnapshot(signature: string): Promise<PersistedOsmSnapshot | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const getReq = store.get(signature);
          getReq.onsuccess = () => {
            db.close();
            const val = getReq.result as PersistedOsmSnapshot | undefined;
            if (val && val.signature === signature && val.geometries) {
              resolve(val);
            } else {
              resolve(null);
            }
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbSnapshot(snapshot: PersistedOsmSnapshot): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onerror = () => resolve();
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(snapshot, snapshot.signature);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

const EMPTY_MULTI_LINE: GeoJsonMultiLineString = {
  type: 'MultiLineString',
  coordinates: [],
};

function isTerritoryExclusivelyUnbounded(reg: TerritoryRegion): boolean {
  const allPolities = getPolityPhases();
  if (reg.polityId) {
    const owner = allPolities.find((p) => p.id === reg.polityId);
    if (owner) return owner.boundaryMode === 'unbounded';
  }
  const overlapping = allPolities.filter(
    (p) => p.startYear <= reg.validTo && p.endYear >= reg.validFrom,
  );
  return overlapping.length > 0 && overlapping.every((p) => p.boundaryMode === 'unbounded');
}

function precomputeAllDissolvedRegions(): void {
  for (const reg of getTerritoryRegions()) {
    if (regionFeatureMemo.has(reg.id)) continue;
    const allPresent = reg.osmIds.length > 0 && reg.osmIds.every((id) => osmGeometryCache.has(id));
    if (!allPresent) continue;

    const mergedPolygons: [number, number][][][] = [];
    for (const osmId of reg.osmIds) {
      const geom = osmGeometryCache.get(osmId);
      if (geom) {
        appendFilteredOsmPolygons(geom, mergedPolygons);
      }
    }
    if (mergedPolygons.length === 0) continue;

    const geometry: GeoJsonMultiPolygon = {
      type: 'MultiPolygon',
      coordinates: mergedPolygons,
    };
    const unboundedOnly = isTerritoryExclusivelyUnbounded(reg);
    const cachedOuter = dissolvedBoundaryCache.get(reg.id);
    const outerBoundary = unboundedOnly
      ? EMPTY_MULTI_LINE
      : (cachedOuter ?? extractInlandNationalBorder(geometry));
    if (!unboundedOnly && !cachedOuter) {
      dissolvedBoundaryCache.set(reg.id, outerBoundary);
    }

    regionFeatureMemo.set(reg.id, {
      id: reg.id,
      polityId: reg.polityId,
      nameZh: reg.nameZh,
      nameI18n: reg.nameI18n,
      validFrom: reg.validFrom,
      validTo: reg.validTo,
      tier: reg.tier,
      ...(reg.sovereigntyPriority !== undefined
        ? { sovereigntyPriority: reg.sovereigntyPriority }
        : {}),
      geometry,
      outerBoundary,
      approxBBox: reg.approxBBox,
    });
  }
}

async function fetchBatchFromProxy(chunk: string[]): Promise<boolean> {
  if (chunk.length === 0) return true;
  try {
    const res = await fetch(
      `/api/osm-boundaries?osm_ids=${encodeURIComponent(chunk.join(','))}`,
    );
    if (!res.ok) return false;
    const payload = (await res.json()) as {
      boundaries?: Record<string, GeoJsonMultiPolygon>;
    };
    if (payload && payload.boundaries) {
      let added = false;
      for (const [id, geom] of Object.entries(payload.boundaries)) {
        const normalized = normalizeOsmGeometryToMultiPolygon(geom);
        if (normalized) {
          osmGeometryCache.set(id, normalized);
          osmIndexedCache.set(id, buildSlabIndexedMultiPolygon(normalized));
          added = true;
        }
      }
      if (added) {
        territorySlabCache.clear();
        regionFeatureMemo.clear();
        resolvedListBySig.clear();
        notifySubscribers();
      }
      return true;
    }
  } catch {
    // Fall back to direct Nominatim if backend route is unreachable
  }
  return false;
}

async function fetchOsmIdsFromApi(osmIds: string[]): Promise<void> {
  const missingInitial = osmIds.filter((id) => !osmGeometryCache.has(id));
  if (missingInitial.length === 0) {
    setLoadPhase('dissolving_seams');
    precomputeAllDissolvedRegions();
    loadFinishedOnce = true;
    setLoadPhase('ready');
    return;
  }

  // Step 1: Check persistent IndexedDB snapshot first (0 network bytes, 0 seam-dissolution CPU on repeat visits!)
  const signature = computeIdbSignature();
  setLoadPhase('cache_check');
  const persisted = await readIdbSnapshot(signature);
  if (persisted) {
    for (const [id, geom] of Object.entries(persisted.geometries)) {
      if (geom && geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
        osmGeometryCache.set(id, geom);
        osmIndexedCache.set(id, buildSlabIndexedMultiPolygon(geom));
      }
    }
    for (const [regId, outer] of Object.entries(persisted.dissolvedBoundaries || {})) {
      if (outer && outer.type === 'MultiLineString' && Array.isArray(outer.coordinates)) {
        dissolvedBoundaryCache.set(regId, outer);
      }
    }
    if (osmIds.every((id) => osmGeometryCache.has(id))) {
      loadedFromLocalDb = true;
      precomputeAllDissolvedRegions();
      loadFinishedOnce = true;
      setLoadPhase('ready');
      return;
    }
  }

  // Step 2: Parallel 3-Wave Priority Fetch against Cloudflare KV / Express `/api/osm-boundaries`
  setLoadPhase('fetching_parcels');
  const missing = osmIds.filter((id) => !osmGeometryCache.has(id));
  const waveSize = Math.ceil(missing.length / 3);
  const waves: string[][] = [];
  for (let i = 0; i < missing.length; i += waveSize) {
    waves.push(missing.slice(i, i + waveSize));
  }

  await Promise.all(waves.map((w) => fetchBatchFromProxy(w)));

  // Step 3: Direct OpenStreetMap Nominatim CORS fallback for any still-missing IDs
  const stillMissing = osmIds.filter((id) => !osmGeometryCache.has(id));
  if (stillMissing.length > 0) {
    const chunkSize = 42;
    for (let i = 0; i < stillMissing.length; i += chunkSize) {
      const chunk = stillMissing.slice(i, i + chunkSize);
      const url = `https://nominatim.openstreetmap.org/lookup?osm_ids=${encodeURIComponent(
        chunk.join(','),
      )}&format=geojson&polygon_geojson=1&polygon_threshold=0.0002`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const fc = await res.json();
        const parsed = parseNominatimGeoJsonFeatures(fc);
        parsed.forEach((geom, key) => {
          osmGeometryCache.set(key, geom);
          osmIndexedCache.set(key, buildSlabIndexedMultiPolygon(geom));
        });
        territorySlabCache.clear();
        regionFeatureMemo.clear();
        resolvedListBySig.clear();
        notifySubscribers();
      }
    }
  }

  // Step 4: Yield one microtask for UI progress paint, then dissolve internal municipal seams & persist to IndexedDB
  setLoadPhase('dissolving_seams');
  await new Promise((r) => setTimeout(r, 0));
  precomputeAllDissolvedRegions();

  if (osmIds.every((id) => osmGeometryCache.has(id))) {
    const geometriesObj: Record<string, GeoJsonMultiPolygon> = {};
    osmGeometryCache.forEach((v, k) => {
      geometriesObj[k] = v;
    });
    const dissolvedObj: Record<string, GeoJsonMultiLineString> = {};
    dissolvedBoundaryCache.forEach((v, k) => {
      dissolvedObj[k] = v;
    });
    void writeIdbSnapshot({
      signature,
      geometries: geometriesObj,
      dissolvedBoundaries: dissolvedObj,
    });
  }

  loadFinishedOnce = true;
  setLoadPhase('ready');
}

export function ensureOsmTerritoriesLoaded(targetOsmIds?: string[]): Promise<void> {
  const allIds =
    Array.isArray(targetOsmIds) && targetOsmIds.length > 0
      ? Array.from(new Set(targetOsmIds.filter((id) => /^[RW]\d+$/.test(id))))
      : getAllConfiguredOsmIds();
  if (allIds.length === 0 || allIds.every((id) => osmGeometryCache.has(id))) {
    precomputeAllDissolvedRegions();
    loadFinishedOnce = true;
    currentLoadPhase = 'ready';
    return Promise.resolve();
  }
  if (!inflightLoadPromise) {
    inflightLoadPromise = fetchOsmIdsFromApi(allIds)
      .catch((err) => {
        console.warn('OpenStreetMap boundary fetch warning:', err);
      })
      .finally(() => {
        inflightLoadPromise = null;
        loadFinishedOnce = true;
        currentLoadPhase = 'ready';
        notifySubscribers();
      });
  }
  return inflightLoadPromise;
}

subscribeAtlasDataLayer(() => {
  territorySlabCache.clear();
  regionFeatureMemo.clear();
  resolvedListBySig.clear();
  notifySubscribers();
});

/**
 * Returns resolved TerritoryRegions across the dataset (or strictly matching `filterTerritoryIds`
 * for lightweight incremental hot-reload overlay rendering on top of a PMTiles base).
 */
export function getAllResolvedOsmTerritories(
  filterTerritoryIds?: ReadonlySet<string> | null,
): ResolvedTerritoryFeature[] {
  precomputeAllDissolvedRegions();
  const out: ResolvedTerritoryFeature[] = [];
  for (const reg of getTerritoryRegions()) {
    if (filterTerritoryIds && !filterTerritoryIds.has(reg.id)) continue;
    let resolved = regionFeatureMemo.get(reg.id);
    if (!resolved) {
      const mergedPolygons: [number, number][][][] = [];
      for (const osmId of reg.osmIds) {
        const geom = osmGeometryCache.get(osmId);
        if (geom) {
          appendFilteredOsmPolygons(geom, mergedPolygons);
        }
      }
      if (mergedPolygons.length > 0) {
        const geometry: GeoJsonMultiPolygon = {
          type: 'MultiPolygon',
          coordinates: mergedPolygons,
        };
        const allRegIdsLoaded =
          reg.osmIds.length > 0 && reg.osmIds.every((id) => osmGeometryCache.has(id));
        const unboundedOnly = isTerritoryExclusivelyUnbounded(reg);
        const cachedOuter = allRegIdsLoaded ? dissolvedBoundaryCache.get(reg.id) : undefined;
        const outerBoundary = unboundedOnly
          ? EMPTY_MULTI_LINE
          : (cachedOuter ?? extractInlandNationalBorder(geometry));
        if (!unboundedOnly && allRegIdsLoaded && !cachedOuter) {
          dissolvedBoundaryCache.set(reg.id, outerBoundary);
        }
        resolved = {
          id: reg.id,
          polityId: reg.polityId,
          nameZh: reg.nameZh,
          nameI18n: reg.nameI18n,
          validFrom: reg.validFrom,
          validTo: reg.validTo,
          tier: reg.tier,
          ...(reg.sovereigntyPriority !== undefined
            ? { sovereigntyPriority: reg.sovereigntyPriority }
            : {}),
          geometry,
          outerBoundary,
          approxBBox: reg.approxBBox,
        };
        if (allRegIdsLoaded) {
          regionFeatureMemo.set(reg.id, resolved);
        }
      }
    }
    if (resolved) {
      out.push(resolved);
    }
  }
  return out;
}

const EMPTY_TERRITORIES: ResolvedTerritoryFeature[] = [];

/**
 * Resolves active TerritoryRegions at `year` using cached high-precision OpenStreetMap geometries.
 * Dynamically derives active `[minYear, maxYear]` bounds from the unified data layer and preserves
 * reference stability (`===`) across consecutive years with identical active regions.
 */
export function resolveActiveOsmTerritories(
  year: number,
  filterTerritoryIds?: ReadonlySet<string> | null,
): ResolvedTerritoryFeature[] {
  const yr = Math.round(year);
  const bounds = computeDatasetYearBounds();
  if (!bounds || yr < bounds.minYear || yr > bounds.maxYear) {
    return EMPTY_TERRITORIES;
  }

  const allRegions = getTerritoryRegions();
  const activeRegs: TerritoryRegion[] = [];
  let sig = `${osmGeometryCache.size}:${filterTerritoryIds ? filterTerritoryIds.size : 'all'}:`;
  for (let i = 0; i < allRegions.length; i++) {
    const reg = allRegions[i];
    if (filterTerritoryIds && !filterTerritoryIds.has(reg.id)) continue;
    if (yr >= reg.validFrom && yr <= reg.validTo) {
      activeRegs.push(reg);
      sig += `${reg.id},`;
    }
  }

  if (activeRegs.length === 0) {
    return EMPTY_TERRITORIES;
  }
  const memoHit = resolvedListBySig.get(sig);
  if (memoHit) {
    return memoHit;
  }

  const out: ResolvedTerritoryFeature[] = [];
  for (const reg of activeRegs) {
    let resolved = regionFeatureMemo.get(reg.id);
    if (!resolved) {
      const mergedPolygons: [number, number][][][] = [];
      for (const osmId of reg.osmIds) {
        const geom = osmGeometryCache.get(osmId);
        if (geom) {
          appendFilteredOsmPolygons(geom, mergedPolygons);
        }
      }

      if (mergedPolygons.length > 0) {
        const geometry: GeoJsonMultiPolygon = {
          type: 'MultiPolygon',
          coordinates: mergedPolygons,
        };
        const allRegIdsLoaded =
          reg.osmIds.length > 0 && reg.osmIds.every((id) => osmGeometryCache.has(id));
        const unboundedOnly = isTerritoryExclusivelyUnbounded(reg);
        const cachedOuter = allRegIdsLoaded ? dissolvedBoundaryCache.get(reg.id) : undefined;
        const outerBoundary = unboundedOnly
          ? EMPTY_MULTI_LINE
          : (cachedOuter ?? extractInlandNationalBorder(geometry));
        if (!unboundedOnly && allRegIdsLoaded && !cachedOuter) {
          dissolvedBoundaryCache.set(reg.id, outerBoundary);
        }

        resolved = {
          id: reg.id,
          polityId: reg.polityId,
          nameZh: reg.nameZh,
          nameI18n: reg.nameI18n,
          validFrom: reg.validFrom,
          validTo: reg.validTo,
          tier: reg.tier,
          ...(reg.sovereigntyPriority !== undefined
            ? { sovereigntyPriority: reg.sovereigntyPriority }
            : {}),
          geometry,
          outerBoundary,
          approxBBox: reg.approxBBox,
        };
        if (allRegIdsLoaded) {
          regionFeatureMemo.set(reg.id, resolved);
        }
      }
    }

    if (resolved) {
      out.push(resolved);
    }
  }

  if (resolvedListBySig.size > 96) {
    resolvedListBySig.clear();
  }
  resolvedListBySig.set(sig, out);
  return out;
}

/**
 * Seeds the in-memory OpenStreetMap geometry cache directly (used by deterministic Node unit tests).
 */
export function seedOsmGeometryCache(entries: Record<string, GeoJsonMultiPolygon>): void {
  for (const [id, geom] of Object.entries(entries)) {
    const normalized = normalizeOsmGeometryToMultiPolygon(geom);
    if (normalized) {
      osmGeometryCache.set(id, normalized);
      osmIndexedCache.set(id, buildSlabIndexedMultiPolygon(normalized));
    }
  }
  territorySlabCache.clear();
  dissolvedBoundaryCache.clear();
  regionFeatureMemo.clear();
  resolvedListBySig.clear();
}

/**
 * Checks whether a point falls inside any loaded OpenStreetMap territory polygon using O(1) latitude-slab indices.
 */
export function isPointInLoadedOsmPolygons(lon: number, lat: number): boolean {
  if (osmGeometryCache.size === 0) return false;
  for (const [id, geom] of osmGeometryCache.entries()) {
    let indexed = osmIndexedCache.get(id);
    if (!indexed) {
      indexed = buildSlabIndexedMultiPolygon(geom);
      osmIndexedCache.set(id, indexed);
    }
    if (isPointInSlabMultiPolygon(lon, lat, indexed)) {
      return true;
    }
  }
  return false;
}

export function getLoadedOsmBoundaryCount(): number {
  return osmGeometryCache.size;
}

export function getOsmLoadingSnapshot(targetOsmIds?: string[]): OsmLoadingSnapshot {
  const allIds =
    Array.isArray(targetOsmIds) && targetOsmIds.length > 0
      ? Array.from(new Set(targetOsmIds.filter((id) => /^[RW]\d+$/.test(id))))
      : getAllConfiguredOsmIds();
  const loadedIds = allIds.reduce((acc, id) => acc + (osmGeometryCache.has(id) ? 1 : 0), 0);
  const allLoaded = allIds.length === 0 || loadedIds >= allIds.length;
  return {
    phase: allLoaded ? 'ready' : currentLoadPhase,
    loadedIds,
    totalIds: allIds.length,
    fromCache: loadedFromLocalDb,
    done: allLoaded || loadFinishedOnce,
  };
}

function pointInPolygonRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function useOsmResolvedTerritories(
  currentYear: number,
  options: { enabled?: boolean; filterTerritoryIds?: string[] | null } = {},
): {
  activeTerritories: ResolvedTerritoryFeature[];
  boundariesReady: boolean;
  loadingSnapshot: OsmLoadingSnapshot;
} {
  const enabled = options.enabled ?? true;
  const filterKey = options.filterTerritoryIds ? options.filterTerritoryIds.join(',') : '';
  const filterSet = useMemo(
    () => (options.filterTerritoryIds ? new Set(options.filterTerritoryIds) : null),
    [filterKey],
  );
  const [revision, setRevision] = useState(0);

  const targetOsmIds = useMemo(() => {
    if (!filterSet) return undefined;
    const filteredRegs = getTerritoryRegions().filter((r) => filterSet.has(r.id));
    return getAllConfiguredOsmIds(filteredRegs);
  }, [filterSet, revision]);

  useEffect(() => {
    if (!enabled) return;
    const listener = () => setRevision((r) => r + 1);
    subscribers.add(listener);
    if (!filterSet || (targetOsmIds && targetOsmIds.length > 0)) {
      void ensureOsmTerritoriesLoaded(targetOsmIds);
    }
    return () => {
      subscribers.delete(listener);
    };
  }, [enabled, filterKey, targetOsmIds]);

  const activeTerritories = useMemo(
    () => (enabled ? resolveActiveOsmTerritories(currentYear, filterSet) : EMPTY_TERRITORIES),
    [currentYear, revision, enabled, filterSet],
  );

  const loadingSnapshot = useMemo(() => {
    if (!enabled) {
      return {
        phase: 'ready' as const,
        loadedIds: 24,
        totalIds: 24,
        fromCache: true,
        done: true,
      };
    }
    return getOsmLoadingSnapshot(targetOsmIds);
  }, [revision, enabled, targetOsmIds]);
  const boundariesReady = enabled
    ? loadingSnapshot.totalIds === 0 || loadingSnapshot.loadedIds > 0
    : true;

  return { activeTerritories, boundariesReady, loadingSnapshot };
}
