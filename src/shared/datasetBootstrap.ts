import type { RawDatasetFile } from './atlasDataLayer';
import { GENERATED_DATASET_FILES } from './generatedDatasets';

/**
 * Default runtime dataset bootstrap (used by Node scripts, unit tests, and Edge fallback).
 * In browser builds, Vite replaces this module with `datasetBootstrap.browser.ts` so zero
 * civilization dataset JSON is embedded in the frontend JS bundle.
 */
export function getBuiltinDatasetFiles(): RawDatasetFile[] {
  return GENERATED_DATASET_FILES;
}
