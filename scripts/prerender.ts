import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderFullDocument } from '../src/entry-ssr';
import { injectPrerenderedHtml } from '../src/utils/appRoutes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');

function writeHtmlFile(relativeOutPath: string, html: string): void {
  const fullPath = path.join(DIST_DIR, relativeOutPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, html, 'utf8');
}

function main(): void {
  if (!fs.existsSync(INDEX_FILE)) {
    throw new Error(`Expected Vite build output at ${INDEX_FILE}. Run "vite build" first.`);
  }

  const baseSpaTemplate = fs.readFileSync(INDEX_FILE, 'utf8');

  // 1. Clean SPA entrypoints for the interactive 3D Atlas (/app and /atlas)
  const atlasHtml = injectPrerenderedHtml(baseSpaTemplate, 'atlas', '');
  writeHtmlFile(path.join('app', 'index.html'), atlasHtml);
  writeHtmlFile(path.join('atlas', 'index.html'), atlasHtml);

  // 2. Statically pre-rendered pure-English official website & legal routes
  writeHtmlFile('index.html', renderFullDocument(baseSpaTemplate, '/'));
  writeHtmlFile(path.join('privacy', 'index.html'), renderFullDocument(baseSpaTemplate, '/privacy'));
  writeHtmlFile(path.join('terms', 'index.html'), renderFullDocument(baseSpaTemplate, '/terms'));

  console.log(
    '[prerender] Built static pre-rendered HTML for /, /privacy, /terms and SPA shells for /app, /atlas.',
  );
}

main();
