/**
 * zod is not (yet) a direct dependency of @immo-sim/web, so it is not resolvable as a bare
 * specifier from this package. Re-export the engine's copy (same pnpm store entry zod@4.x that
 * @anthropic-ai/sdk's zod helpers use). Replace with `export { z } from 'zod'` once `zod` is
 * added to apps/web/package.json.
 */
export { z } from '../../../../packages/engine/node_modules/zod';
