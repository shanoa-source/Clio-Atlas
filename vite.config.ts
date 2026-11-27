import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'clio-decouple-browser-datasets',
        enforce: 'pre',
        resolveId(source, importer) {
          if (
            importer &&
            (source === './datasetBootstrap' ||
              source === './datasetBootstrap.ts' ||
              source.endsWith('/shared/datasetBootstrap') ||
              source.endsWith('/shared/datasetBootstrap.ts'))
          ) {
            return path.resolve(__dirname, 'src/shared/datasetBootstrap.browser.ts');
          }
          return null;
        },
      },
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/maplibre-gl')) return 'vendor-maplibre';
            if (id.includes('node_modules/three')) return 'vendor-three';
            if (
              id.includes('node_modules/d3-geo') ||
              id.includes('node_modules/topojson-client') ||
              id.includes('node_modules/world-atlas')
            ) {
              return 'vendor-geo';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
