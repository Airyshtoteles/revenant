import { defineConfig } from 'vitest/config';

// Tests run in Node, where `window` and `document` do not exist (Requirement 11.6).
// `test/contracts.types.ts` is compiled by the Type_Check and never run by Vitest.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Property tests run 100 or more generated cases each.
    testTimeout: 30_000,
  },
});
