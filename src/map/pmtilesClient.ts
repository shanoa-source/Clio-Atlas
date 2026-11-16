import * as maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, SharedPromiseCache } from 'pmtiles';
import {
  TemporalManifest,
  TemporalManifestEpochSpec,
} from '../types/pmtilesManifest';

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

/**
 * Loads `/tiles/temporal_manifest.json` once and registers all macro + epoch detail PMTiles archives.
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
      const json = (await res.json()) as TemporalManifest;
      if (!json || json.schemaVersion !== '1.0.0' || !json.macroArchive?.url) {
        return null;
      }
      // Pre-bind macro + epoch PMTiles instances into shared protocol cache
      const macroReg = registerPmtilesArchiveUrl(json.macroArchive.url);
      void macroReg.instance.getHeader().catch(() => {});
      for (const ep of json.detailEpochs) {
        registerPmtilesArchiveUrl(ep.url);
      }
      cachedManifest = json;
      return json;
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
