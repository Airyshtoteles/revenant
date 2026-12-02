import { YjsRevenantEngine, type RevenantEngine } from '@revenant/core';

// The only file in this app that names a concrete engine. The namespace keys the saved data and the tab channel.
export const engine: RevenantEngine = new YjsRevenantEngine({ namespace: 'peti-kas' });
