import 'dotenv/config';
import express, { Express, Request as ExpressRequest, Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleChatRequest,
  handleDataExportRequest,
  handleDataImportRequest,
  handleDataSchemaRequest,
  handleDataValidateRequest,
  handleOsmBoundariesRequest,
  handleOverviewConfigRequest,
  handleOverviewPreviewRequest,
  handleSpatialDossierRequest,
} from './src/edge/apiHandlers';
import { AtlasStorageAdapter, EdgeEnv } from './src/edge/types';
import {
  discoverBackendDatasetsFromDisk,
  getDataSchemaCatalog,
  importDataToDisk,
  loadDiskSnapshot,
} from './src/server/dataImportService';
import {
  buildOsmLockEntry,
  readLocalOsmGeometryArchive,
  readOsmLockFile,
  writeLocalOsmGeometryArchive,
  writeOsmLockFile,
} from './src/server/osmLockStore';
import { GeoJsonMultiPolygon } from './src/types/history';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const LEGACY_CACHE_DIR = path.join(os.tmpdir(), 'civilization-atlas-osm-cache');
const LEGACY_CACHE_FILE = path.join(LEGACY_CACHE_DIR, 'osm-boundaries-v1.json');

const diskOsmCache = new Map<string, GeoJsonMultiPolygon>();

function loadDiskCache(): void {
  try {
    // 1. Primary persistent workspace archive (`.cache/osm-geometries/osm_geometries_v1.json.gz`)
    const persistent = readLocalOsmGeometryArchive(__dirname);
    for (const [key, geom] of persistent.entries()) {
      diskOsmCache.set(key, geom);
    }
    // 2. Legacy os.tmpdir() seed fallback (migrated automatically on next write)
    if (fs.existsSync(LEGACY_CACHE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(LEGACY_CACHE_FILE, 'utf8')) as Record<
        string,
        GeoJsonMultiPolygon
      >;
      for (const [key, geom] of Object.entries(raw)) {
        if (!diskOsmCache.has(key) && geom && geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
          diskOsmCache.set(key, geom);
        }
      }
    }
  } catch {
    // Ignore corrupt cache and re-fetch cleanly
  }
}

function saveDiskCache(newlyResolved: ReadonlyMap<string, GeoJsonMultiPolygon>): void {
  try {
    for (const [k, v] of newlyResolved.entries()) {
      diskOsmCache.set(k, v);
    }
    writeLocalOsmGeometryArchive(__dirname, diskOsmCache);

    const lockFile = readOsmLockFile(__dirname);
    let lockChanged = false;
    for (const [k, v] of newlyResolved.entries()) {
      if (!lockFile.entries[k]) {
        lockFile.entries[k] = buildOsmLockEntry(k, v, { source: 'nominatim' });
        lockChanged = true;
      }
    }
    if (lockChanged) {
      writeOsmLockFile(__dirname, lockFile);
    }
  } catch {
    // Non-fatal in read-only environments
  }
}

loadDiskCache();

function createNodeDiskStorageAdapter(
  baseDir: string,
  rootSchemaDir: string,
): AtlasStorageAdapter {
  return {
    persistenceKind: 'node-disk',
    async getSnapshot() {
      return loadDiskSnapshot(baseDir);
    },
    async getDetectedDatasets() {
      const localDetected = discoverBackendDatasetsFromDisk(baseDir);
      if (localDetected.datasetIds.length > 0) {
        return localDetected;
      }
      return discoverBackendDatasetsFromDisk(rootSchemaDir);
    },
    async commitImport({ payload, target, mode, dryRun }) {
      return importDataToDisk({
        baseDir,
        payload,
        target,
        mode,
        dryRun,
      });
    },
    async getSchemaCatalog() {
      return getDataSchemaCatalog(rootSchemaDir, baseDir);
    },
  };
}

function buildEdgeEnvFromProcess(): EdgeEnv {
  return {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    APP_URL: process.env.APP_URL,
    CUSTOM_SYSTEM_PROMPT: process.env.CUSTOM_SYSTEM_PROMPT,
  };
}

function expressToWebRequest(req: ExpressRequest): Request {
  const host = req.headers.host || `127.0.0.1:${PORT}`;
  const url = `http://${host}${req.originalUrl || req.url}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headers.set(k, v);
    else if (Array.isArray(v)) headers.set(k, v.join(', '));
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
  return new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
  });
}

async function sendWebResponseToExpress(webRes: Response, res: ExpressResponse): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  const contentType = webRes.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream') && webRes.body) {
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }
    const reader = webRes.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          res.write(Buffer.from(value));
        }
      }
    } finally {
      reader.releaseLock();
      res.end();
    }
    return;
  }

  const text = await webRes.text();
  res.send(text);
}

function serveTileArchiveWithRange(
  req: ExpressRequest,
  res: ExpressResponse,
  candidateDirs: string[],
): void {
  const rawName = String(req.params.fileName || '');
  const safeName = path.basename(rawName);
  if (
    !safeName ||
    safeName !== rawName ||
    (!safeName.endsWith('.pmtiles') && !safeName.endsWith('.json'))
  ) {
    res.status(400).json({ error: 'Invalid tile archive filename.' });
    return;
  }

  let resolvedPath: string | null = null;
  for (const dir of candidateDirs) {
    const candidate = path.join(dir, 'public', 'tiles', safeName);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      resolvedPath = candidate;
      break;
    }
  }

  if (!resolvedPath) {
    res.status(404).json({ error: `Tile artifact "${safeName}" not found.` });
    return;
  }

  const stat = fs.statSync(resolvedPath);
  const strongEtag = `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const contentType = safeName.endsWith('.json')
    ? 'application/json; charset=utf-8'
    : 'application/vnd.pmtiles';

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', strongEtag);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Accept-Ranges, Content-Range, Content-Length, ETag',
  );

  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : stat.size - 1;
    if (!Number.isFinite(start) || start < 0 || start >= stat.size) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const end = Math.min(requestedEnd, stat.size - 1);
    if (!Number.isFinite(end) || end < start) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const chunkLength = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', String(chunkLength));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(resolvedPath, { start, end }).pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(stat.size));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(resolvedPath).pipe(res);
}

export interface CreateApiAppOptions {
  /** Base directory containing `data/` (defaults to workspace root `__dirname`) */
  baseDir?: string;
  /** Directory containing `data/schemas/` (defaults to workspace root `__dirname`) */
  rootSchemaDir?: string;
}

/**
 * Local Node/Express bridge delegating 100% of `/api/*` business logic to the shared
 * Web-standard Edge handlers (`src/edge/apiHandlers.ts`) used by Cloudflare Pages Functions.
 */
export function createApiApp(options: CreateApiAppOptions = {}): Express {
  const effectiveBaseDir = options.baseDir || __dirname;
  const effectiveSchemaDir = options.rootSchemaDir || __dirname;
  const diskStorage = createNodeDiskStorageAdapter(effectiveBaseDir, effectiveSchemaDir);

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/overview-config', async (req, res) => {
    const webRes = await handleOverviewConfigRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.get('/api/data/schema', async (req, res) => {
    const webRes = await handleDataSchemaRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.post('/api/data/validate', async (req, res) => {
    const webRes = await handleDataValidateRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.post('/api/data/import', async (req, res) => {
    const webRes = await handleDataImportRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.get('/api/data/export', async (req, res) => {
    const webRes = await handleDataExportRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.post('/api/data/overview-preview', async (req, res) => {
    const webRes = await handleOverviewPreviewRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.get('/tiles/:fileName', (req, res) => {
    serveTileArchiveWithRange(req, res, [effectiveBaseDir, __dirname]);
  });

  const serveDataShardJson = (
    req: ExpressRequest,
    res: ExpressResponse,
    relParts: string[],
  ): void => {
    const lastPart = relParts[relParts.length - 1] || '';
    for (const part of relParts) {
      if (!part || path.basename(part) !== part || part.includes('..')) {
        res.status(400).json({ error: 'Invalid data shard path.' });
        return;
      }
    }
    if (!lastPart.endsWith('.json')) {
      res.status(400).json({ error: 'Invalid data shard path.' });
      return;
    }
    let resolvedPath: string | null = null;
    for (const dir of [effectiveBaseDir, __dirname]) {
      const candidate = path.join(dir, 'public', 'data', ...relParts);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        resolvedPath = candidate;
        break;
      }
    }
    if (!resolvedPath) {
      res.status(404).json({ error: `Data shard "${relParts.join('/')}" not found.` });
      return;
    }
    const stat = fs.statSync(resolvedPath);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('ETag', `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(resolvedPath).pipe(res);
  };

  app.get('/data/index.json', (req, res) => {
    serveDataShardJson(req, res, ['index.json']);
  });

  app.get('/data/epochs/:fileName', (req, res) => {
    serveDataShardJson(req, res, ['epochs', String(req.params.fileName || '')]);
  });

  app.post('/api/spatial-dossier', async (req, res) => {
    const webRes = await handleSpatialDossierRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.post('/api/chat', async (req, res) => {
    const webRes = await handleChatRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      diskStorage,
    );
    await sendWebResponseToExpress(webRes, res);
  });

  app.get('/api/osm-boundaries', async (req, res) => {
    const webRes = await handleOsmBoundariesRequest(
      expressToWebRequest(req),
      buildEdgeEnvFromProcess(),
      {
        initialCache: diskOsmCache,
        onBatchFetched: saveDiskCache,
      },
    );
    await sendWebResponseToExpress(webRes, res);
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    // Real SSR pre-rendering for /, /privacy, and /terms in dev mode so HTML crawlers and first-paint
    // requests receive complete pre-rendered markup immediately.
    app.get(['/', '/intro', '/privacy', '/terms'], async (req, res, next) => {
      const accept = req.headers.accept || '';
      if (accept && !accept.includes('text/html') && !accept.includes('*/*')) {
        return next();
      }
      try {
        const templatePath = path.join(__dirname, 'index.html');
        const rawTemplate = fs.readFileSync(templatePath, 'utf8');
        const transformedTemplate = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
        const ssrModule = (await vite.ssrLoadModule('/src/entry-ssr.tsx')) as {
          renderFullDocument: (template: string, pathname: string) => string;
        };
        const html = ssrModule.renderFullDocument(transformedTemplate, req.path);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(['/app', '/app/*', '/atlas', '/atlas/*'], (_req, res) => {
      const atlasShell = path.join(distPath, 'app', 'index.html');
      res.sendFile(fs.existsSync(atlasShell) ? atlasShell : path.join(distPath, 'index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  void startServer();
}
