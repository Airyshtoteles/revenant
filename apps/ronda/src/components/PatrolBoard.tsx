import { useState } from 'react';
import type { DevicePeerId, PatrolCheckpoint } from '@revenant/core';
import { PEER_NAME } from '../format';
import { PostRow } from './PostRow';

// The patrol board: one 48 px row per post, divided by etched seams.

interface PatrolBoardProps {
  peer: DevicePeerId;
  posts: readonly PatrolCheckpoint[];
  /** Ids of the posts that a conflict record names. */
  conflictedIds: ReadonlySet<string>;
}

export function PatrolBoard({ peer, posts, conflictedIds }: PatrolBoardProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <ol aria-label={`${PEER_NAME[peer]} patrol board`}>
      {posts.map((post) => (
        <PostRow
          key={post.id}
          peer={peer}
          post={post}
          conflicted={conflictedIds.has(post.id)}
          open={openId === post.id}
          onToggle={() => setOpenId(openId === post.id ? null : post.id)}
        />
      ))}
    </ol>
  );
}
