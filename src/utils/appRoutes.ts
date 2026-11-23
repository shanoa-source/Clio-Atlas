export type AppRouteKind = 'home' | 'atlas' | 'privacy' | 'terms';

export interface RouteHeadMeta {
  title: string;
  description: string;
  canonicalPath: string;
}

export function normalizePathname(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/)[0] || '/';
  const collapsed = withoutQuery.replace(/\/{2,}/g, '/');
  const trimmed = collapsed.replace(/\/+$/, '');
  return trimmed || '/';
}

export function resolveAppRoute(pathname: string): AppRouteKind {
  const clean = normalizePathname(pathname).toLowerCase();
  if (
    clean === '/app' ||
    clean.startsWith('/app/') ||
    clean === '/atlas' ||
    clean.startsWith('/atlas/')
  ) {
    return 'atlas';
  }
  if (clean === '/privacy' || clean.startsWith('/privacy/')) {
    return 'privacy';
  }
  if (clean === '/terms' || clean.startsWith('/terms/')) {
    return 'terms';
  }
  return 'home';
}

export function isStaticPrerenderedRoute(pathname: string): boolean {
  const route = resolveAppRoute(pathname);
  return route === 'home' || route === 'privacy' || route === 'terms';
}

export function getRouteHeadMeta(route: AppRouteKind): RouteHeadMeta {
  switch (route) {
    case 'privacy':
      return {
        title: 'Privacy Policy — Clio Atlas LLC',
        description:
          'Privacy Policy for Clio Atlas LLC detailing anonymous map exploration, local browser storage, and Google Gemini API request handling.',
        canonicalPath: '/privacy',
      };
    case 'terms':
      return {
        title: 'Terms of Service — Clio Atlas LLC',
        description:
          'Terms of Service for Clio Atlas LLC covering Community, Pro, and Institutional & API tiers, vector tile endpoints, and Wyoming governing law.',
        canonicalPath: '/terms',
      };
    case 'atlas':
      return {
        title: 'Clio-Atlas — Live 3D Historical Globe & Spatial GIS',
        description:
          'Interactive 3D globe and 2D world map charting civilizations, single-year historical borders, maritime trade lanes, demographics, and real-time Gemini AI spatial dossiers.',
        canonicalPath: '/app',
      };
    case 'home':
    default:
      return {
        title: 'Clio Atlas — Programmable Historical GIS & AI Spatial Intelligence',
        description:
          'Clio Atlas unifies multi-civilization historical datasets onto a single-year precision 3D globe and 2D map with anachronism-free borders, regional sovereignty compute, and Gemini AI spatial analysis.',
        canonicalPath: '/',
      };
  }
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function injectPrerenderedHtml(
  templateHtml: string,
  route: AppRouteKind,
  renderedMarkup: string,
): string {
  const meta = getRouteHeadMeta(route);
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);

  let html = templateHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  );

  const marker = '<div id="root"></div>';
  if (html.includes(marker)) {
    html = html.replace(marker, `<div id="root">${renderedMarkup}</div>`);
  } else {
    html = html.replace(
      /<div id="root">[\s\S]*?<\/div>/i,
      `<div id="root">${renderedMarkup}</div>`,
    );
  }
  return html;
}
