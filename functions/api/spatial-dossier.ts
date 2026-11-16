import { handleSpatialDossierRequest } from '../../src/edge/apiHandlers';
import { createEdgeStorageAdapter } from '../../src/edge/storage';
import { EdgeEnv, PagesFunction } from '../../src/edge/types';

/**
 * Cloudflare Pages Function: `POST /api/spatial-dossier`
 * Spatial sovereignty breakdown, regime transition count, and empirical dossier aggregation.
 */
export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const storage = createEdgeStorageAdapter(context.env);
  return handleSpatialDossierRequest(context.request, context.env, storage);
};
