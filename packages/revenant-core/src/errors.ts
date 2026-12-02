import type { EngineErrorCode } from './contracts';

/** The error of every rejected engine command. */
export class RevenantEngineError extends Error {
  override readonly name: 'RevenantEngineError';
  readonly code: EngineErrorCode;
  /** The invalid input field or parameter, when one applies (for example "amount" or "entryId"). */
  readonly field: string | undefined;

  // The body assigns every field because erasableSyntaxOnly forbids parameter properties.
  constructor(code: EngineErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'RevenantEngineError';
    this.code = code;
    this.field = field;
  }
}
