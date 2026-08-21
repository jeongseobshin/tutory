import type { PostgrestError } from "@supabase/supabase-js";
import { DomainError, type DomainErrorCode } from "@/lib/domain";

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(code: string, message: string): ActionResult<never> {
  return { ok: false, code, message };
}

/** Human text for the error codes the database raises. */
const MESSAGES: Partial<Record<DomainErrorCode | string, string>> = {
  INSUFFICIENT_CREDIT: "잔여 수업시간이 부족합니다. 결제 탭에서 시간을 충전해 주세요.",
  SLOT_CONFLICT: "선택한 시간에 이미 다른 수업이 있습니다.",
  OUTSIDE_AVAILABILITY: "선생님이 수업 가능한 시간이 아닙니다.",
  ROOM_NOT_OPEN: "아직 입장할 수 없습니다. 수업 시작 10분 전부터 입장할 수 있어요.",
  ROOM_CLOSED: "수업 입장 가능 시간이 지났습니다.",
  NOT_AUTHORIZED: "권한이 없습니다.",
  NOT_FOUND: "요청한 항목을 찾을 수 없습니다.",
  EXPIRED: "응답 기한이 지났습니다.",
  ILLEGAL_TRANSITION: "지금은 처리할 수 없는 상태입니다.",
};

/**
 * The database raises `CODE: 사람이 읽을 메시지`. Split it so the UI can branch
 * on the code and still show the specific text the function produced.
 */
export function fromPostgrestError(error: PostgrestError): ActionResult<never> {
  const match = /^([A-Z_]+):\s*(.*)$/s.exec(error.message);
  if (match) {
    const [, code, detail] = match;
    return fail(code!, detail?.trim() || MESSAGES[code!] || error.message);
  }
  if (error.code === "23505") return fail("DUPLICATE", "이미 등록된 항목입니다.");
  if (error.code === "23P01") return fail("SLOT_CONFLICT", MESSAGES.SLOT_CONFLICT!);
  if (error.code === "42501") return fail("NOT_AUTHORIZED", MESSAGES.NOT_AUTHORIZED!);
  return fail(error.code || "UNKNOWN", error.message);
}

export function fromUnknown(error: unknown): ActionResult<never> {
  if (error instanceof DomainError) {
    return fail(error.code, error.message || MESSAGES[error.code] || "요청을 처리할 수 없습니다.");
  }
  if (error && typeof error === "object" && "message" in error && "code" in error) {
    return fromPostgrestError(error as PostgrestError);
  }
  if (error instanceof Error) return fail("UNKNOWN", error.message);
  return fail("UNKNOWN", "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
