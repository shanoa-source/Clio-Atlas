import {
  mergeLoadedEpochShard,
  setDataShardIndexMetadata,
} from '../shared/atlasDataLayer';
import {
  DataEpochShardMeta,
  DataEpochShardPayload,
  DataShardIndex,
} from '../types/dataShards';
import { TimeRangeSelection } from '../types/history';

let cachedIndex: DataShardIndex | null = null;
let indexPromise: Promise<DataShardIndex | null> | null = null;

const loadedShardPayloads = new Map<string, DataEpochShardPayload>();
const inFlightShardPromises = new Map<string, Promise<DataEpochShardPayload | null>>();

function getClientDataCdnBaseOverride(): string {
  const raw =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_DATA_CDN_BASE_URL
      ? String((import.meta as any).env.VITE_DATA_CDN_BASE_URL).trim()
      : '';
  return raw.replace(/\/+$/, '');
}

function applyDataCdnOverride(urlOrPath: string, fileName: string, explicitBaseUrl?: string): string {
  const override = (explicitBaseUrl ?? getClientDataCdnBaseOverride()).replace(/\/+$/, '');
  if (override) {
    return `${override}/${fileName.replace(/^\/+/, '')}`;
  }
  return urlOrPath;
}

function appendCacheBust(url: string, hash?: string): string {
  if (!hash) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(hash)}`;
}

async function fetchJsonWithFallback<T>(
  primaryUrl: string,
  fallbackLocalUrl: string | null,
  fetchImpl: typeof fetch,
): Promise<T | null> {
  try {
    const res = await fetchImpl(primaryUrl, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      return (await res.json()) as T;
    }
  } catch {
    // Fall through to local fallback URL if remote CDN fails
  }

  if (fallbackLocalUrl && fallbackLocalUrl !== primaryUrl) {
    try {
      const fallbackRes = await fetchImpl(fallbackLocalUrl, {
        headers: { Accept: 'application/json' },
      });
      if (fallbackRes.ok) {
        return (await fallbackRes.json()) as T;
      }
    } catch {
      // Unreachable
    }
  }
  return null;
}

/**
 * Loads `index.json` (< 10 KB) once per session and immediately hydrates global bounds
 * and epoch presets into `atlasDataLayer` without downloading any epoch payload.
 */
export function loadDataShardIndex(
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): Promise<DataShardIndex | null> {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (indexPromise) return indexPromise;

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) return Promise.resolve(null);

  const primaryUrl = applyDataCdnOverride('/data/index.json', 'index.json', options.baseUrl);
  const fallbackUrl = primaryUrl !== '/data/index.json' ? '/data/index.json' : null;

  indexPromise = fetchJsonWithFallback<DataShardIndex>(primaryUrl, fallbackUrl, fetchImpl)
    .then((raw) => {
      if (!raw || raw.schemaVersion !== '1.0.0' || !Array.isArray(raw.epochs)) {
        indexPromise = null;
        return null;
      }
      const normalized: DataShardIndex = {
        ...raw,
        epochs: raw.epochs.map((ep) => ({
          ...ep,
          url: applyDataCdnOverride(ep.url, ep.fileName, options.baseUrl),
        })),
      };
      cachedIndex = normalized;
      setDataShardIndexMetadata(normalized);
      return normalized;
    })
    .catch(() => {
      indexPromise = null;
      return null;
    });

  return indexPromise;
}

export function getCachedDataShardIndex(): DataShardIndex | null {
  return cachedIndex;
}

/**
 * Resolves all epoch shards overlapping `[minYear, maxYear]`.
 * Falls back to the closest temporal epoch shard when scrubbing an inter-epoch gap.
 */
export function resolveDataShardsForWindow(
  index: DataShardIndex,
  minYear: number,
  maxYear: number,
): DataEpochShardMeta[] {
  const epochs = index.epochs;
  if (!epochs || epochs.length === 0) return [];

  const lo = Math.min(minYear, maxYear);
  const hi = Math.max(minYear, maxYear);

  const overlapping = epochs.filter((ep) => Math.max(ep.minYear, lo) <= Math.min(ep.maxYear, hi));
  if (overlapping.length > 0) {
    return overlapping;
  }

  const centerYear = Math.round((lo + hi) * 0.5);
  let best = epochs[0];
  let bestDist = Infinity;
  for (const ep of epochs) {
    const dist = centerYear < ep.minYear ? ep.minYear - centerYear : centerYear - ep.maxYear;
    if (dist < bestDist) {
      bestDist = dist;
      best = ep;
    }
  }
  return [best];
}

/**
 * Resolves immediate neighbor epoch shards (previous/next epoch + lookahead window)
 * for background prefetching while the user scrubs the timeline — mirroring `pmtilesClient.ts`.
 */
export function resolveAdjacentDataShards(
  index: DataShardIndex,
  year: number,
  lookaheadYears = 300,
): DataEpochShardMeta[] {
  const epochs = index.epochs;
  if (!epochs || epochs.length <= 1) return [];

  const active = resolveDataShardsForWindow(index, year, year);
  const activeIds = new Set(active.map((e) => e.id));
  const neighbors = new Map<string, DataEpochShardMeta>();

  for (let i = 0; i < epochs.length; i++) {
    const ep = epochs[i];
    if (activeIds.has(ep.id)) {
      if (i > 0 && !activeIds.has(epochs[i - 1].id)) {
        neighbors.set(epochs[i - 1].id, epochs[i - 1]);
      }
      if (i + 1 < epochs.length && !activeIds.has(epochs[i + 1].id)) {
        neighbors.set(epochs[i + 1].id, epochs[i + 1]);
      }
    } else if (year >= ep.minYear - lookaheadYears && year <= ep.maxYear + lookaheadYears) {
      neighbors.set(ep.id, ep);
    }
  }

  return Array.from(neighbors.values());
}

/**
 * Fetches a single epoch business-attribute shard (`epochs/<epoch_id>.json?v=<hash>`)
 * with deduplication, content-hash caching, CDN->local fallback, and `atlasDataLayer` hydration.
 */
export function loadDataEpochShard(
  shard: DataEpochShardMeta,
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): Promise<DataEpochShardPayload | null> {
  const cached = loadedShardPayloads.get(shard.id);
  if (cached && cached.hash === shard.hash) {
    return Promise.resolve(cached);
  }

  const inflightKey = `${shard.id}:${shard.hash}`;
  const existingPromise = inFlightShardPromises.get(inflightKey);
  if (existingPromise) return existingPromise;

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) return Promise.resolve(null);

  const resolvedUrl = applyDataCdnOverride(shard.url, shard.fileName, options.baseUrl);
  const primaryUrl = appendCacheBust(resolvedUrl, shard.hash);
  const localUrl = appendCacheBust(`/data/${shard.fileName.replace(/^\/+/, '')}`, shard.hash);

  const req = fetchJsonWithFallback<DataEpochShardPayload>(
    primaryUrl,
    primaryUrl !== localUrl ? localUrl : null,
    fetchImpl,
  )
    .then((payload) => {
      if (!payload || payload.schemaVersion !== '1.0.0' || payload.epochId !== shard.id) {
        return null;
      }
      loadedShardPayloads.set(shard.id, payload);
      mergeLoadedEpochShard(payload);
      return payload;
    })
    .catch(() => null)
    .finally(() => {
      inFlightShardPromises.delete(inflightKey);
    });

  inFlightShardPromises.set(inflightKey, req);
  return req;
}

/**
 * Background prefetcher for adjacent epoch shards (non-blocking, mirrors `prefetchEpochHeadersNearYear`).
 */
export function prefetchAdjacentDataShards(
  index: DataShardIndex,
  year: number,
  options: { fetchImpl?: typeof fetch; baseUrl?: string; lookaheadYears?: number } = {},
): Promise<void> {
  const neighbors = resolveAdjacentDataShards(index, year, options.lookaheadYears ?? 300);
  const pending = neighbors.filter((ep) => {
    const existing = loadedShardPayloads.get(ep.id);
    return !existing || existing.hash !== ep.hash;
  });
  if (pending.length === 0) return Promise.resolve();

  return Promise.all(pending.map((ep) => loadDataEpochShard(ep, options))).then(() => undefined);
}

/**
 * Primary frontend lifecycle entrypoint:
 * 1. Ensures `index.json` is loaded.
 * 2. Eagerly fetches ONLY the epoch shard(s) covering `currentYear` / `selectedRange`.
 * 3. Schedules non-blocking prefetch for immediate neighbor epochs.
 */
export async function ensureDataShardsForYear(
  currentYear: number,
  selectedRange: TimeRangeSelection = null,
  options: {
    fetchImpl?: typeof fetch;
    baseUrl?: string;
    prefetchAdjacent?: boolean;
    lookaheadYears?: number;
  } = {},
): Promise<DataEpochShardPayload[]> {
  const index = await loadDataShardIndex({
    fetchImpl: options.fetchImpl,
    baseUrl: options.baseUrl,
  });
  if (!index) return [];

  const minY = selectedRange ? Math.min(selectedRange[0], selectedRange[1]) : currentYear;
  const maxY = selectedRange ? Math.max(selectedRange[0], selectedRange[1]) : currentYear;
  const targetShards = resolveDataShardsForWindow(index, minY, maxY);

  const loaded = (
    await Promise.all(
      targetShards.map((shard) =>
        loadDataEpochShard(shard, {
          fetchImpl: options.fetchImpl,
          baseUrl: options.baseUrl,
        }),
      ),
    )
  ).filter((p): p is DataEpochShardPayload => p !== null);

  if (options.prefetchAdjacent !== false) {
    void prefetchAdjacentDataShards(index, currentYear, {
      fetchImpl: options.fetchImpl,
      baseUrl: options.baseUrl,
      lookaheadYears: options.lookaheadYears,
    });
  }

  return loaded;
}

export function getLoadedDataShardIds(): string[] {
  return Array.from(loadedShardPayloads.keys()).sort((a, b) => a.localeCompare(b));
}

export function resetDataShardClientCache(): void {
  cachedIndex = null;
  indexPromise = null;
  loadedShardPayloads.clear();
  inFlightShardPromises.clear();
}
