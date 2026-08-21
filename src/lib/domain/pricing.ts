import {
  MINUTES_PER_HOUR,
  PRICE_KRW_PER_HOUR,
  TOPUP_HOUR_STEP,
  TOPUP_MAX_HOURS,
  TOPUP_MIN_HOURS,
} from "./constants";
import { DomainError } from "./errors";

/** KRW charged for a whole-hour top-up. */
export function topupPriceKrw(hours: number): number {
  assertValidTopupHours(hours);
  return hours * PRICE_KRW_PER_HOUR;
}

/** Minutes of lesson time granted by a whole-hour top-up. */
export function topupMinutes(hours: number): number {
  assertValidTopupHours(hours);
  return hours * MINUTES_PER_HOUR;
}

export function assertValidTopupHours(hours: number): void {
  if (!Number.isInteger(hours)) {
    throw new DomainError("INVALID_TOPUP", "충전은 1시간 단위로만 가능합니다.", { hours });
  }
  if (hours < TOPUP_MIN_HOURS) {
    throw new DomainError("INVALID_TOPUP", `최소 ${TOPUP_MIN_HOURS}시간부터 충전할 수 있습니다.`, {
      hours,
    });
  }
  if (hours > TOPUP_MAX_HOURS) {
    throw new DomainError("INVALID_TOPUP", `한 번에 최대 ${TOPUP_MAX_HOURS}시간까지 충전할 수 있습니다.`, {
      hours,
    });
  }
  if (hours % TOPUP_HOUR_STEP !== 0) {
    throw new DomainError("INVALID_TOPUP", "충전은 1시간 단위로만 가능합니다.", { hours });
  }
}

/**
 * Value of a block of lesson minutes at the student-facing rate.
 * Used for refund maths and for showing "what this booking is worth".
 */
export function minutesToKrw(minutes: number): number {
  return Math.round((minutes / MINUTES_PER_HOUR) * PRICE_KRW_PER_HOUR);
}

/** What the master owes a teacher for a block of taught minutes. */
export function payoutKrw(minutes: number, ratePerHourKrw: number): number {
  return Math.round((minutes / MINUTES_PER_HOUR) * ratePerHourKrw);
}

export function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / MINUTES_PER_HOUR);
  const m = minutes % MINUTES_PER_HOUR;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}
