import * as maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, SharedPromiseCache } from 'pmtiles';
import {
  computePolityCompileDigest,
  computeTerritoryCompileDigest,
} from '../shared/atlasDataLayer';
import {
  ImportedPolityRecord,
  ImportedTerritoryRecord,
} from '../types/history';
import {
  TemporalManifest,
  TemporalManifestEpochSpec,
} from '../types/pmtilesManifest';

export interface IncrementalOverlayDelta {
  hasUncompiledGeo: boolean;
  deltaTerritories: ImportedTerritoryRecord[];
  deltaPolities: ImportedPolityRecord[];
  deltaTerritoryIds: string[];
  deltaOsmIds: string[];
  /** Territory IDs already present in PMTiles whose base fill/border should be suppressed because the overlay renders an updated version */
  supersededTerritoryIds: string[];
}

function extractCompiledPolityIdsFromManifest(manifest: TemporalManifest): Set<string> {
  if (Array.isArray(manifest.compiledPolityIds) && manifest.compiledPolityIds.length > 0) {
    return new Set(manifest.compiledPolityIds);
  }
  // Backward compatibility with legacy manifests lacking `compiledPolityIds`: parse polity IDs from `catalogSig`
  const out = new Set<string>();
  const polityPart = (manifest.catalogSig || '').split('###')[0] || '';
  for (const entry of polityPart.split(',')) {
    const id = entry.split(':')[0]?.trim();
    if (id) out.add(id);
  }
  return out;
}

/**
 * Computes the minimal incremental hot-reload overlay delta relative to a pre-compiled `TemporalManifest`:
 * - Compiled & unmodified records remain 100% on the high-speed Two-Tier PMTiles base.
 * - Only newly added or digest-modified territories/polities are routed to the lightweight GeoJSON overlay.
 */
export function computeUncompiledOverlayDelta(
  manifest: TemporalManifest | null,
  allPolities: ImportedPolityRecord[],
  allTerritories: ImportedTerritoryRecord[],
): IncrementalOverlayDelta {
  if (!manifest) {
    return {
      hasUncompiledGeo: false,
      deltaTerritories: [],
      deltaPolities: [],
      deltaTerritoryIds: [],
      deltaOsmIds: [],
      supersededTerritoryIds: [],
    };
  }

  const compiledTerritoryIds = new Set<string>(
    Array.isArray(manifest.compiledTerritoryIds) && manifest.compiledTerritoryIds.length > 0
      ? manifest.compiledTerritoryIds
      : manifest.territories.map((t) => t.id),
  );
  const compiledPolityIds = extractCompiledPolityIdsFromManifest(manifest);
  const territoryDigests = manifest.territoryDigests;
  const polityDigests = manifest.polityDigests;

  const polityById = new Map<string, ImportedPolityRecord>();
  for (const p of allPolities) {
    polityById.set(p.id, p);
  }

  const dirtyPolityIds = new Set<string>();
  const dirtyPolityGroups = new Set<string>();
  for (const p of allPolities) {
    const inManifest = compiledPolityIds.has(p.id);
    const digestChanged = Boolean(
      inManifest &&
        polityDigests &&
        typeof polityDigests[p.id] === 'string' &&
        polityDigests[p.id] !== computePolityCompileDigest(p),
    );
    if (!inManifest || digestChanged) {
      dirtyPolityIds.add(p.id);
      if (p.polityGroupId) {
        dirtyPolityGroups.add(p.polityGroupId);
      }
    }
  }

  const deltaTerritories: ImportedTerritoryRecord[] = [];
  const supersededTerritoryIds: string[] = [];
  const referencedPolityIds = new Set<string>();
  const referencedPolityGroups = new Set<string>();

  for (const t of allTerritories) {
    const inManifest = compiledTerritoryIds.has(t.id);
    const digestChanged = Boolean(
      inManifest &&
        territoryDigests &&
        typeof territoryDigests[t.id] === 'string' &&
        territoryDigests[t.id] !== computeTerritoryCompileDigest(t),
    );
    const refPol = t.polityId ? polityById.get(t.polityId) : undefined;
    const polityChanged =
      (t.polityId ? dirtyPolityIds.has(t.polityId) : false) ||
      Boolean(refPol?.polityGroupId && dirtyPolityGroups.has(refPol.polityGroupId));

    if (!inManifest || digestChanged || polityChanged) {
      deltaTerritories.push(t);
      if (inManifest) {
        supersededTerritoryIds.push(t.id);
      }
      if (t.polityId) {
        referencedPolityIds.add(t.polityId);
      }
      if (refPol?.polityGroupId) {
        referencedPolityGroups.add(refPol.polityGroupId);
      }
    }
  }

  const deltaPolities = allPolities.filter(
    (p) =>
      dirtyPolityIds.has(p.id) ||
      referencedPolityIds.has(p.id) ||
      Boolean(p.polityGroupId && referencedPolityGroups.has(p.polityGroupId)),
  );

  const deltaOsmIdSet = new Set<string>();
  for (const t of deltaTerritories) {
    for (const oid of t.osmIds) {
      if (/^[RW]\d+$/.test(oid)) {
        deltaOsmIdSet.add(oid);
      }
    }
  }

  const hasUncompiledGeo =
    deltaTerritories.length > 0 ||
    deltaPolities.some((p) => p.boundaryMode === 'unbounded' && dirtyPolityIds.has(p.id));

  return {
    hasUncompiledGeo,
    deltaTerritories,
    deltaPolities,
    deltaTerritoryIds: deltaTerritories.map((t) => t.id),
    deltaOsmIds: Array.from(deltaOsmIdSet),
    supersededTerritoryIds,
  };
}

let sharedProtocol: Protocol | null = null;
let sharedCache: SharedPromiseCache | null = null;
const registeredPmtilesInstances = new Map<string, PMTiles>();
const prefetchedHeaderUrls = new Set<string>();

let manifestPromise: Promise<TemporalManifest | null> | null = null;
let cachedManifest: TemporalManifest | null = null;

function resolveAbsoluteHttpUrl(relativeOrAbsoluteUrl: string): string {
  if (/^https?:\/\//i.test(relativeOrAbsoluteUrl)) {
    return relativeOrAbsoluteUrl;
  }
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:3000';
  const normalizedPath = relativeOrAbsoluteUrl.startsWith('/')
    ? relativeOrAbsoluteUrl
    : `/${relativeOrAbsoluteUrl}`;
  return `${origin}${normalizedPath}`;
}

/**
 * Registers the `pmtiles://` protocol handler with MapLibre GL JS once per browser session,
 * backed by a bounded `SharedPromiseCache` (max 192 directory/tile promises) to protect mobile RAM.
 */
export function ensurePmtilesProtocolRegistered(): Protocol {
  if (sharedProtocol) return sharedProtocol;

  sharedCache = new SharedPromiseCache(192, true);
  sharedProtocol = new Protocol({ metadata: true });
  try {
    maplibregl.addProtocol('pmtiles', sharedProtocol.tile);
  } catch {
    // Already registered in HMR / multi-mount test scenarios
  }
  return sharedProtocol;
}

/**
 * Registers a `.pmtiles` HTTP archive URL with the shared `Protocol` and returns the canonical
 * `pmtiles://http(s)://...` URL ready for MapLibre `{ type: 'vector', url: 'pmtiles://...' }`.
 */
export function registerPmtilesArchiveUrl(relativeOrAbsoluteUrl: string): {
  pmtilesProtocolUrl: string;
  httpUrl: string;
  instance: PMTiles;
} {
  const protocol = ensurePmtilesProtocolRegistered();
  const httpUrl = resolveAbsoluteHttpUrl(relativeOrAbsoluteUrl);
  let instance = registeredPmtilesInstances.get(httpUrl);
  if (!instance) {
    instance = new PMTiles(httpUrl, sharedCache ?? undefined);
    protocol.add(instance);
    registeredPmtilesInstances.set(httpUrl, instance);
  }
  return {
    pmtilesProtocolUrl: `pmtiles://${httpUrl}`,
    httpUrl,
    instance,
  };
}

function extractArchiveFileName(urlOrPath: string): string {
  const clean = urlOrPath.split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function applyClientTilesCdnOverride(manifestUrl: string): string {
  const rawEnvBase =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TILES_CDN_BASE_URL
      ? String((import.meta as any).env.VITE_TILES_CDN_BASE_URL).trim()
      : '';
  if (!rawEnvBase) return manifestUrl;
  const base = rawEnvBase.replace(/\/+$/, '');
  const fileName = extractArchiveFileName(manifestUrl);
  return `${base}/${fileName}`;
}

async function probePmtilesHeaderWithTimeout(
  instance: PMTiles,
  timeoutMs = 2500,
): Promise<boolean> {
  try {
    await Promise.race([
      instance.getHeader(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PMTiles header timeout')), timeoutMs),
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads `/tiles/temporal_manifest.json` once and registers all macro + epoch detail PMTiles archives.
 * Uses Cloudflare R2 (`https://tiles.clioatlas.org/...` or `VITE_TILES_CDN_BASE_URL`) as primary source,
 * and gracefully falls back to local `/tiles/<fileName>` in local dev if the remote bucket isn't populated yet.
 */
export function loadTemporalManifest(): Promise<TemporalManifest | null> {
  if (cachedManifest) return Promise.resolve(cachedManifest);
  if (manifestPromise) return manifestPromise;

  if (typeof fetch !== 'function') {
    return Promise.resolve(null);
  }

  manifestPromise = fetch('/tiles/temporal_manifest.json', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const rawJson = (await res.json()) as TemporalManifest;
      if (!rawJson || rawJson.schemaVersion !== '1.0.0' || !rawJson.macroArchive?.url) {
        return null;
      }

      let effectiveMacroUrl = applyClientTilesCdnOverride(rawJson.macroArchive.url);
      let effectiveEpochs = rawJson.detailEpochs.map((ep) => ({
        ...ep,
        url: applyClientTilesCdnOverride(ep.url),
      }));

      const macroReg = registerPmtilesArchiveUrl(effectiveMacroUrl);
      const isRemoteUrl = /^https?:\/\//i.test(effectiveMacroUrl);

      if (isRemoteUrl) {
        const remoteReachable = await probePmtilesHeaderWithTimeout(macroReg.instance);
        if (!remoteReachable) {
          const localMacroUrl = `/tiles/${extractArchiveFileName(effectiveMacroUrl)}`;
          const localReg = registerPmtilesArchiveUrl(localMacroUrl);
          const localReachable = await probePmtilesHeaderWithTimeout(localReg.instance);
          if (localReachable) {
            effectiveMacroUrl = localMacroUrl;
            effectiveEpochs = rawJson.detailEpochs.map((ep) => ({
              ...ep,
              url: `/tiles/${extractArchiveFileName(ep.url)}`,
            }));
          }
        }
      } else {
        void macroReg.instance.getHeader().catch(() => {});
      }

      const resolvedManifest: TemporalManifest = {
        ...rawJson,
        macroArchive: {
          ...rawJson.macroArchive,
          url: effectiveMacroUrl,
        },
        detailEpochs: effectiveEpochs,
      };

      registerPmtilesArchiveUrl(resolvedManifest.macroArchive.url);
      for (const ep of resolvedManifest.detailEpochs) {
        registerPmtilesArchiveUrl(ep.url);
      }

      cachedManifest = resolvedManifest;
      return resolvedManifest;
    })
    .catch(() => null);

  return manifestPromise;
}

export function getCachedTemporalManifest(): TemporalManifest | null {
  return cachedManifest;
}

/**
 * Resolves the active `Z5–Z9` detail epoch archive for `year` (falling back to nearest epoch
 * when scrubbing across inter-epoch transition gaps so `Z5+` vector sources remain valid).
 */
export function resolveDetailEpochForYear(
  manifest: TemporalManifest,
  year: number,
): TemporalManifestEpochSpec | null {
  const epochs = manifest.detailEpochs;
  if (!epochs || epochs.length === 0) return null;

  for (let i = 0; i < epochs.length; i++) {
    const ep = epochs[i];
    if (year >= ep.minYear && year <= ep.maxYear) {
      return ep;
    }
  }

  let best = epochs[0];
  let bestDist = Infinity;
  for (let i = 0; i < epochs.length; i++) {
    const ep = epochs[i];
    const dist = year < ep.minYear ? ep.minYear - year : year - ep.maxYear;
    if (dist < bestDist) {
      bestDist = dist;
      best = ep;
    }
  }
  return best;
}

/**
 * Temporal Sliding-Window Header Prefetcher:
 * Warms the 16KB PMTiles root header/directory for the active epoch and any adjacent epoch within `lookaheadYears`
 * so crossing epoch boundaries at `Z5+` incurs zero root-directory latency.
 */
export function prefetchEpochHeadersNearYear(
  manifest: TemporalManifest,
  year: number,
  lookaheadYears = 180,
): void {
  for (const ep of manifest.detailEpochs) {
    if (year >= ep.minYear - lookaheadYears && year <= ep.maxYear + lookaheadYears) {
      const { httpUrl, instance } = registerPmtilesArchiveUrl(ep.url);
      if (!prefetchedHeaderUrls.has(httpUrl)) {
        prefetchedHeaderUrls.add(httpUrl);
        void instance.getHeader().catch(() => {
          prefetchedHeaderUrls.delete(httpUrl);
        });
      }
    }
  }
}
