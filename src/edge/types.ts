import {
  AtlasRawStoreSnapshot,
  BundleCollectionKey,
  ImportedDataQueryFilter,
  ImportExecutionResult,
  ImportMode,
  ImportTarget,
} from '../shared/dataValidator';
import {
  AppLanguage,
  AtlasImportBundle,
  BookListItem,
  CustomHistoricalEvent,
  GeoBBox,
  ImportedPolityRecord,
  ImportedTerritoryRecord,
} from '../types/history';

/**
 * Minimal Cloudflare Workers KVNamespace interface compatible with Cloudflare Pages Functions bindings.
 */
export interface KVNamespaceLike {
  get(key: string, type?: 'text'): Promise<string | null>;
  get<T = unknown>(key: string, type: 'json'): Promise<T | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; metadata?: Record<string, unknown> },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * Minimal Cloudflare D1 (Edge SQLite) interface compatible with `@cloudflare/workers-types` `D1Database`.
 */
export interface D1ResultMeta {
  changed_db?: boolean;
  changes?: number;
  duration?: number;
  last_row_id?: number;
  rows_read?: number;
  rows_written?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  error?: string;
  meta: D1ResultMeta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface SpatiotemporalWindowQuery {
  startYear: number;
  endYear: number;
  bbox?: GeoBBox;
  territoryId?: string;
  language?: AppLanguage;
}

export interface SpatiotemporalWindowResult {
  universe: AtlasImportBundle;
  books: BookListItem[];
  customEvents: CustomHistoricalEvent[];
  customSystemPrompt: string;
  querySource: 'cloudflare-d1' | 'snapshot-fallback';
}

/**
 * Environment bindings injected into Cloudflare Pages Functions (`context.env`)
 * and bridged from `process.env` when running locally under `tsx server.ts`.
 */
export interface EdgeEnv {
  /** Gemini API key configured in Cloudflare Pages Secrets (`wrangler pages secret put GEMINI_API_KEY`) or `.dev.vars` */
  GEMINI_API_KEY?: string;
  /** Optional public deployment URL */
  APP_URL?: string;
  /** Optional system prompt override via Cloudflare Pages environment variable */
  CUSTOM_SYSTEM_PROMPT?: string;
  /** Primary Cloudflare D1 (Edge SQLite) binding for indexed spatio-temporal queries & transactional upserts */
  ATLAS_DB?: D1DatabaseLike;
  /** Legacy Cloudflare Workers KV namespace fallback for runtime `POST /api/data/import` storage */
  ATLAS_DATA_KV?: KVNamespaceLike;
  /** Cloudflare Workers KV namespace for persistent OpenStreetMap boundary polygon caching */
  OSM_CACHE_KV?: KVNamespaceLike;
  [key: string]: unknown;
}

/**
 * Standard Cloudflare Pages Functions `EventContext` signature.
 */
export interface PagesEventContext<
  Env = EdgeEnv,
  Params extends string = string,
  Data extends Record<string, unknown> = Record<string, unknown>,
> {
  request: Request;
  functionPath: string;
  waitUntil: (promise: Promise<unknown>) => void;
  passThroughOnException: () => void;
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  env: Env;
  params: Record<Params, string | string[]>;
  data: Data;
}

export type PagesFunction<
  Env = EdgeEnv,
  Params extends string = string,
  Data extends Record<string, unknown> = Record<string, unknown>,
> = (context: PagesEventContext<Env, Params, Data>) => Response | Promise<Response>;

/**
 * Runtime-agnostic storage adapter shared between Cloudflare Pages Functions (D1 / KV / Isolate Memory)
 * and local Node/Bun development (`data/` filesystem).
 */
export interface AtlasStorageAdapter {
  readonly persistenceKind: 'cloudflare-d1' | 'node-disk' | 'cloudflare-kv' | 'edge-memory';
  getSnapshot(): Promise<AtlasRawStoreSnapshot>;
  getDetectedDatasets?(): Promise<{
    datasetIds: string[];
    mergedBundle: AtlasImportBundle;
  }>;
  /** SQL-indexed export query (implemented natively on Cloudflare D1 to avoid full-snapshot scans) */
  queryExport?(
    filter: ImportedDataQueryFilter & { scope?: 'runtime' | 'all' },
  ): Promise<Partial<AtlasImportBundle> & { schemaVersion: '1.0.0' }>;
  /** SQL-indexed spatio-temporal slice for `/api/spatial-dossier`, `/api/data/overview-preview`, and `/api/chat` */
  querySpatiotemporalWindow?(
    params: SpatiotemporalWindowQuery,
  ): Promise<SpatiotemporalWindowResult>;
  /** Indexed foreign-key & OSM-conflict reference lookup for `/api/data/validate` */
  getValidationReferenceContext?(): Promise<{
    existingPolities: ImportedPolityRecord[];
    existingTerritories: ImportedTerritoryRecord[];
  }>;
  commitImport(params: {
    payload: unknown;
    target: ImportTarget;
    mode: ImportMode;
    dryRun: boolean;
  }): Promise<ImportExecutionResult>;
  getSchemaCatalog(): Promise<{
    schemaVersion: '1.0.0';
    schema: Record<string, unknown>;
    templates: Record<string, unknown>;
    counts: Record<BundleCollectionKey, number>;
  }>;
}
