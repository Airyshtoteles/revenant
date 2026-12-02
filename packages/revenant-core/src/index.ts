export type * from './contracts';
export { MERGE_POLICY_DECLARATION } from './merge-policy';
export { formatConflictReason, pickLwwWinner, resolveConflict } from './conflict-resolver';
export type { ConflictInput, FieldEdit, LwwOutcome } from './conflict-resolver';
export { RevenantEngineError } from './errors';
export { MockRevenantEngine } from './mock-engine';
export type { MockEngineConfig } from './mock-engine';
export { YjsRevenantEngine } from './yjs-engine';
export type {
  DocPersistence,
  PersistenceFactory,
  TabChannel,
  TabChannelFactory,
  YjsEngineConfig,
} from './yjs-engine';
