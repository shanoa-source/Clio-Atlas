import type { RawDatasetFile } from './atlasDataLayer';

/**
 * Browser bundle stub swapped in by `vite.config.ts`:
 * Decouples the frontend JS bundle size completely from civilization dataset JSON files.
 * Static datasets are loaded lazily on demand from `/data/index.json` + `/data/epochs/<epoch_id>.json`.
 */
export function getBuiltinDatasetFiles(): RawDatasetFile[] {
  return [];
}
