// vitest is not a dependency of @immo-sim/web; run with the engine's binary:
//   ../../packages/engine/node_modules/.bin/vitest run --root .
// (Plain object export so this file does not need to resolve 'vitest/config'.)
export default {
  test: {
    include: ['lib/**/*.test.ts'],
    environment: 'node',
  },
};
