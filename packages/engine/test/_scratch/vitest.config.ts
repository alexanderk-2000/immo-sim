import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/_scratch/*.bench.ts'], testTimeout: 600000 } });
