import { useSyncExternalStore } from 'react';
import type { CheckpointStatus, DevicePeerId, EngineSnapshot, PatrolCheckpoint } from '@revenant/core';
import { engine } from './engine';
import { PEER_IDS } from './format';

// The telegraph log. A snapshot holds only the latest edit of each post, so the log is built here:
// one event per edit that a replica has learned, in the order it was learned. The store lives at
// module level so the tape survives a switch between views. A drop in a Peer's logical clock means
// the seed was restored, and that replica's tape starts over from the seed edits.

export interface TelegraphEvent {
  /** One edit of one post: unique within a replica's tape. */
  readonly key: string;
  readonly time: number;
  readonly deviceId: DevicePeerId;
  readonly postId: string;
  readonly clock: number;
  readonly status: CheckpointStatus;
  readonly note: string;
}

function eventOf(checkpoint: PatrolCheckpoint): TelegraphEvent {
  return {
    key: `${checkpoint.id}:${checkpoint.deviceId}:${checkpoint.logicalClock}:${checkpoint.updatedAt}`,
    time: checkpoint.updatedAt,
    deviceId: checkpoint.deviceId,
    postId: checkpoint.id,
    clock: checkpoint.logicalClock,
    status: checkpoint.status,
    note: checkpoint.note,
  };
}

function byTime(a: TelegraphEvent, b: TelegraphEvent): number {
  if (a.time !== b.time) return a.time - b.time;
  if (a.clock !== b.clock) return a.clock - b.clock;
  return a.postId < b.postId ? -1 : a.postId > b.postId ? 1 : 0;
}

function seedTape(snapshot: EngineSnapshot, peer: DevicePeerId): readonly TelegraphEvent[] {
  return Object.freeze(snapshot.peers[peer].checkpoints.map(eventOf).sort(byTime));
}

const first = engine.getSnapshot();
const tapes: Record<DevicePeerId, readonly TelegraphEvent[]> = {
  'device-a': seedTape(first, 'device-a'),
  'device-b': seedTape(first, 'device-b'),
};
const clocks: Record<DevicePeerId, number> = {
  'device-a': first.peers['device-a'].logicalClock,
  'device-b': first.peers['device-b'].logicalClock,
};
const listeners = new Set<() => void>();

function ingest(snapshot: EngineSnapshot): void {
  let changed = false;
  for (const peer of PEER_IDS) {
    const replica = snapshot.peers[peer];
    if (replica.logicalClock < clocks[peer]) {
      tapes[peer] = seedTape(snapshot, peer);
      changed = true;
    } else {
      const known = new Set(tapes[peer].map((event) => event.key));
      const added = replica.checkpoints.map(eventOf).filter((event) => !known.has(event.key)).sort(byTime);
      if (added.length > 0) {
        tapes[peer] = Object.freeze([...tapes[peer], ...added]);
        changed = true;
      }
    }
    clocks[peer] = replica.logicalClock;
  }
  if (changed) {
    for (const listener of [...listeners]) listener();
  }
}

// The engine lives as long as the page, so this subscription is never removed.
engine.subscribe(() => ingest(engine.getSnapshot()));

function subscribeTape(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTelegraph(peer: DevicePeerId): readonly TelegraphEvent[] {
  return useSyncExternalStore(subscribeTape, () => tapes[peer]);
}
