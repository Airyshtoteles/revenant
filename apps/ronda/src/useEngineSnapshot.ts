import { useSyncExternalStore } from 'react';
import type { EngineSnapshot } from '@revenant/core';
import { engine } from './engine';

// Module-level functions: stable references, and no reliance on method binding.
const subscribe = (listener: () => void) => engine.subscribe(listener);
const getSnapshot = () => engine.getSnapshot();

export function useEngineSnapshot(): EngineSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot);
}
