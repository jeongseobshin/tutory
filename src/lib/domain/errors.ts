export type DomainErrorCode =
  | "INVALID_DURATION"
  | "INVALID_SESSIONS_PER_WEEK"
  | "INVALID_WEEKS"
  | "INVALID_SLOT"
  | "DUPLICATE_SLOT"
  | "INSUFFICIENT_CREDIT"
  | "INSUFFICIENT_HOLD"
  | "INVALID_TOPUP"
  | "SLOT_CONFLICT"
  | "OUTSIDE_AVAILABILITY"
  | "ROOM_NOT_OPEN"
  | "ROOM_CLOSED"
  | "ILLEGAL_TRANSITION"
  | "NOT_AUTHORIZED"
  | "PROVIDER_NOT_CONFIGURED"
  | "INVALID_RUBRIC"
  | "EMPTY_PAYOUT";

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(e: unknown): e is DomainError {
  return e instanceof DomainError;
}
