import { MockRevenantEngine, type RevenantEngine } from '@revenant/core';

// The only file in this app that names a concrete engine. Phase 4 replaces this expression.
export const engine: RevenantEngine = new MockRevenantEngine();
