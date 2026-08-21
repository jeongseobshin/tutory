import { REQUEST_EXPIRY_HOURS } from "./constants";
import {
  assertSufficientCredit,
  hold,
  releaseHold,
  settleHold,
  type WalletMutation,
} from "./credits";
import { DomainError } from "./errors";
import {
  expandWeeklyPlan,
  findConflict,
  findUnavailable,
  planTotalMinutes,
  type AvailabilityWindow,
  type BusyInterval,
} from "./schedule";
import type { BookingRequestStatus, LessonOccurrence, Wallet, WeeklyPlan } from "./types";

const MS_PER_HOUR = 3_600_000;

export interface BookingContext {
  wallet: Wallet;
  /** Everything already on the student's calendar. */
  studentBusy: BusyInterval[];
  /** Everything already on the teacher's calendar (across all students). */
  teacherBusy: BusyInterval[];
  /** The teacher's declared weekly windows. Empty means "no restriction declared". */
  teacherAvailability: AvailabilityWindow[];
  now: Date;
}

export interface BookingQuote {
  occurrences: LessonOccurrence[];
  totalMinutes: number;
  sessionsPerWeek: number;
  firstLessonAt: Date;
  lastLessonAt: Date;
}

/**
 * Validate a proposed plan against credit, calendars and the teacher's availability,
 * without mutating anything. The booking form calls this on every keystroke so the
 * student sees the same errors the server will raise.
 */
export function quoteBooking(plan: WeeklyPlan, ctx: BookingContext): BookingQuote {
  const occurrences = expandWeeklyPlan(plan);
  const totalMinutes = planTotalMinutes(plan);

  const first = occurrences[0];
  const last = occurrences[occurrences.length - 1];
  if (!first || !last) {
    throw new DomainError("INVALID_SLOT", "생성된 수업이 없습니다.", {});
  }
  if (first.startsAt.getTime() <= ctx.now.getTime()) {
    throw new DomainError("INVALID_SLOT", "이미 지난 시간으로는 수업을 신청할 수 없습니다.", {
      firstLessonAt: first.startsAt.toISOString(),
    });
  }

  const unavailable = findUnavailable(occurrences, ctx.teacherAvailability);
  if (unavailable.length > 0) {
    throw new DomainError("OUTSIDE_AVAILABILITY", "선생님이 수업 가능한 시간이 아닙니다.", {
      count: unavailable.length,
      firstAt: unavailable[0]!.startsAt.toISOString(),
    });
  }

  const studentConflict = findConflict(occurrences, ctx.studentBusy);
  if (studentConflict) {
    throw new DomainError("SLOT_CONFLICT", "이미 예약한 다른 수업과 시간이 겹칩니다.", {
      at: studentConflict.occurrence.startsAt.toISOString(),
    });
  }

  const teacherConflict = findConflict(occurrences, ctx.teacherBusy);
  if (teacherConflict) {
    throw new DomainError("SLOT_CONFLICT", "선생님의 다른 수업과 시간이 겹칩니다.", {
      at: teacherConflict.occurrence.startsAt.toISOString(),
    });
  }

  assertSufficientCredit(ctx.wallet, totalMinutes);

  return {
    occurrences,
    totalMinutes,
    sessionsPerWeek: plan.slots.length,
    firstLessonAt: first.startsAt,
    lastLessonAt: last.startsAt,
  };
}

export interface SubmittedRequest {
  quote: BookingQuote;
  mutation: WalletMutation;
  expiresAt: Date;
}

/** Student submits: minutes are held, not yet spent. */
export function submitBookingRequest(plan: WeeklyPlan, ctx: BookingContext): SubmittedRequest {
  const quote = quoteBooking(plan, ctx);
  const mutation = hold(ctx.wallet, quote.totalMinutes);
  const expiryCandidate = new Date(ctx.now.getTime() + REQUEST_EXPIRY_HOURS * MS_PER_HOUR);
  // Never let a request outlive the lesson it is booking.
  const expiresAt =
    expiryCandidate < quote.firstLessonAt ? expiryCandidate : quote.firstLessonAt;
  return { quote, mutation, expiresAt };
}

const ALLOWED_REQUEST_TRANSITIONS: Record<BookingRequestStatus, BookingRequestStatus[]> = {
  pending: ["accepted", "declined", "countered", "withdrawn", "expired"],
  countered: ["accepted", "declined", "withdrawn", "expired"],
  accepted: [],
  declined: [],
  withdrawn: [],
  expired: [],
};

export function canTransitionRequest(from: BookingRequestStatus, to: BookingRequestStatus): boolean {
  return ALLOWED_REQUEST_TRANSITIONS[from].includes(to);
}

export function assertRequestTransition(from: BookingRequestStatus, to: BookingRequestStatus): void {
  if (!canTransitionRequest(from, to)) {
    throw new DomainError("ILLEGAL_TRANSITION", `신청 상태를 ${from}에서 ${to}(으)로 바꿀 수 없습니다.`, {
      from,
      to,
    });
  }
}

/** Teacher accepts: the held minutes are spent and the lessons become real. */
export function acceptBookingRequest(
  wallet: Wallet,
  totalMinutes: number,
  from: BookingRequestStatus = "pending",
): WalletMutation {
  assertRequestTransition(from, "accepted");
  return settleHold(wallet, totalMinutes);
}

/** Teacher declines, student withdraws, or the clock runs out: give the hold back. */
export function releaseBookingRequest(
  wallet: Wallet,
  totalMinutes: number,
  from: BookingRequestStatus,
  to: Extract<BookingRequestStatus, "declined" | "withdrawn" | "expired">,
): WalletMutation {
  assertRequestTransition(from, to);
  return releaseHold(wallet, totalMinutes);
}

export function isExpired(expiresAt: Date, now: Date): boolean {
  return now.getTime() >= expiresAt.getTime();
}
