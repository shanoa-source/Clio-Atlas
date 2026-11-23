import { createRoot, hydrateRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import App from './App.tsx';
import './index.css';
import { isStaticPrerenderedRoute } from './utils/appRoutes';

const rootEl = document.getElementById('root')!;

if (rootEl.hasChildNodes() && isStaticPrerenderedRoute(window.location.pathname)) {
  hydrateRoot(rootEl, <App />);
} else {
  createRoot(rootEl).render(<App />);
}
