import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRouteHeadMeta,
  injectPrerenderedHtml,
  isStaticPrerenderedRoute,
  resolveAppRoute,
} from './appRoutes';
import { renderFullDocument, renderStaticRoute } from '../entry-ssr';

test('resolveAppRoute routes / to home, /app and /atlas to 3D atlas, and /privacy and /terms to legal pages', () => {
  assert.equal(resolveAppRoute('/'), 'home');
  assert.equal(resolveAppRoute('/intro'), 'home');
  assert.equal(resolveAppRoute('/app'), 'atlas');
  assert.equal(resolveAppRoute('/app/'), 'atlas');
  assert.equal(resolveAppRoute('/atlas'), 'atlas');
  assert.equal(resolveAppRoute('/atlas/classical'), 'atlas');
  assert.equal(resolveAppRoute('/privacy'), 'privacy');
  assert.equal(resolveAppRoute('/terms'), 'terms');

  assert.equal(isStaticPrerenderedRoute('/'), true);
  assert.equal(isStaticPrerenderedRoute('/privacy'), true);
  assert.equal(isStaticPrerenderedRoute('/terms'), true);
  assert.equal(isStaticPrerenderedRoute('/app'), false);
  assert.equal(isStaticPrerenderedRoute('/atlas'), false);
});

test('renderStaticRoute pre-renders the complete pure-English official homepage at / with all required sections and legal details', () => {
  const { route, appHtml } = renderStaticRoute('/');
  assert.equal(route, 'home');

  const requiredPhrases = [
    'Programmable Historical GIS &amp; AI Spatial Intelligence',
    'Launch Live 3D Atlas',
    'View Pricing &amp; API',
    '/images/clio-atlas-live-preview.png',
    'Built for Precision Historical Mapping',
    'Anachronism-Free 3D Globe &amp; 2D Map',
    'Single-Year 60 FPS Chronometer',
    'Quantitative Thematic Overlays',
    'AI Spatial Dossier &amp; Streaming Analysis',
    'Designed for Research, Media &amp; Education',
    'Universities &amp; Spatial Historians',
    'Documentary &amp; Media Production',
    'EdTech &amp; Interactive Publishing',
    'Engineering Architecture',
    'Two-Tier PMTiles v3 &amp; Dissolved Polities',
    'Dual-Rate GPU Rendering Engine',
    'Edge Spatial Compute &amp; Google Gemini AI Pipeline',
    'Simple, Scalable Pricing',
    '$0',
    '$19',
    'Custom Pricing',
    'Join Pro Early Access',
    'Contact Sales',
    'About Clio Atlas LLC',
    'Bo Cheng',
    '30 N Gould St Ste N, Sheridan, WY 82801, United States',
    'devteamcontact@clioatlas.org',
    'github.com/shanoa-source',
    '© 2026 Clio Atlas LLC. All rights reserved.',
  ];

  for (const phrase of requiredPhrases) {
    assert.ok(
      appHtml.includes(phrase),
      `Expected pre-rendered homepage HTML to include: "${phrase}"`,
    );
  }
  assert.equal(appHtml.includes('Most Popular'), false);
  assert.equal(appHtml.includes('$199'), false);
});

test('renderFullDocument injects SSR markup and route-specific SEO title and description for /, /privacy, and /terms', () => {
  const sampleTemplate = `<!doctype html>
<html lang="en" class="dark">
  <head>
    <title>Clio-Atlas</title>
    <meta name="description" content="placeholder" />
    <meta property="og:title" content="Clio-Atlas" />
    <meta property="og:description" content="placeholder" />
    <meta name="twitter:title" content="Clio-Atlas" />
    <meta name="twitter:description" content="placeholder" />
  </head>
  <body><div id="root"></div></body>
</html>`;

  const homeDoc = renderFullDocument(sampleTemplate, '/');
  assert.ok(
    homeDoc.includes(
      '<title>Clio Atlas — Programmable Historical GIS &amp; AI Spatial Intelligence</title>',
    ),
  );
  assert.ok(homeDoc.includes('Programmable Historical GIS &amp; AI Spatial Intelligence'));

  const privacyDoc = renderFullDocument(sampleTemplate, '/privacy');
  assert.ok(privacyDoc.includes('<title>Privacy Policy — Clio Atlas LLC</title>'));
  assert.ok(privacyDoc.includes('Effective Date: November 17, 2026 · Last Updated: November 23, 2026'));

  const termsDoc = renderFullDocument(sampleTemplate, '/terms');
  assert.ok(termsDoc.includes('<title>Terms of Service — Clio Atlas LLC</title>'));
  assert.ok(termsDoc.includes('Effective Date: November 17, 2026 · Governing Law: State of Wyoming, USA'));
  assert.equal(termsDoc.includes('$199'), false);

  const atlasShell = injectPrerenderedHtml(sampleTemplate, 'atlas', '');
  assert.ok(atlasShell.includes('<div id="root"></div>'));
  assert.ok(atlasShell.includes('Live 3D Historical Globe'));
});
