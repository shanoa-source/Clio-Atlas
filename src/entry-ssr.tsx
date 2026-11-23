import React from 'react';
import { renderToString } from 'react-dom/server';
import { LegalPage } from './components/LegalPage';
import { OfficialHomePage } from './components/OfficialHomePage';
import { AppRouteKind, injectPrerenderedHtml, resolveAppRoute } from './utils/appRoutes';

export interface PrerenderResult {
  route: AppRouteKind;
  appHtml: string;
}

export function renderStaticRoute(pathname: string): PrerenderResult {
  const route = resolveAppRoute(pathname);
  if (route === 'privacy') {
    return {
      route,
      appHtml: renderToString(React.createElement(LegalPage, { kind: 'privacy' })),
    };
  }
  if (route === 'terms') {
    return {
      route,
      appHtml: renderToString(React.createElement(LegalPage, { kind: 'terms' })),
    };
  }
  return {
    route: 'home',
    appHtml: renderToString(React.createElement(OfficialHomePage)),
  };
}

export function renderFullDocument(templateHtml: string, pathname: string): string {
  const { route, appHtml } = renderStaticRoute(pathname);
  return injectPrerenderedHtml(templateHtml, route, appHtml);
}
