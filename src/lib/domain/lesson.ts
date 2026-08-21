import {
  FREE_CANCEL_HOURS,
  LATE_CANCEL_REFUND_RATE,
  LESSON_STEP_MINUTES,
  ROOM_GRACE_AFTER_MINUTES,
  ROOM_OPENS_BEFORE_MINUTES,
} from "./constants";
import { DomainError } from "./errors";
import type { LessonStatus, RubricScores } from "./types";

const MS_PER_MINUTE = 60_000;

export interface LessonTiming {
  startsAt: Date;
  durationMinutes: number;
}

export function lessonEnd(lesson: LessonTiming): Date {
  return new Date(lesson.startsAt.getTime() + lesson.durationMinutes * MS_PER_MINUTE);
}

export function roomOpensAt(lesson: LessonTiming): Date {
  return new Date(lesson.startsAt.getTime() - ROOM_OPENS_BEFORE_MINUTES * MS_PER_MINUTE);
}

export function roomClosesAt(lesson: LessonTiming): Date {
  return new Date(lessonEnd(lesson).getTime() + ROOM_GRACE_AFTER_MINUTES * MS_PER_MINUTE);
}

export type RoomState =
  | { phase: "too_early"; opensAt: Date; msUntilOpen: number }
  | { phase: "open"; closesAt: Date; msUntilClose: number }
  | { phase: "closed"; closedAt: Date };

export function roomState(lesson: LessonTiming, now: Date): RoomState {
  const opensAt = roomOpensAt(lesson);
  const closesAt = roomClosesAt(lesson);
  if (now < opensAt) {
    return { phase: "too_early", opensAt, msUntilOpen: opensAt.getTime() - now.getTime() };
  }
  if (now > closesAt) {
    return { phase: "closed", closedAt: closesAt };
  }
  return { phase: "open", closesAt, msUntilClose: closesAt.getTime() - now.getTime() };
}

/** Whether the "수업 시작" button on the teacher profile should be live. */
export function canJoinRoom(lesson: LessonTiming, status: LessonStatus, now: Date): boolean {
  if (status !== "scheduled" && status !== "live") return false;
  return roomState(lesson, now).phase === "open";
}

export function assertCanJoinRoom(lesson: LessonTiming, status: LessonStatus, now: Date): void {
  if (status !== "scheduled" && status !== "live") {
    throw new DomainError("ILLEGAL_TRANSITION", "이미 종료되었거나 취소된 수업입니다.", { status });
  }
  const state = roomState(lesson, now);
  if (state.phase === "too_early") {
    throw new DomainError(
      "ROOM_NOT_OPEN",
      `수업 시작 ${ROOM_OPENS_BEFORE_MINUTES}분 전부터 입장할 수 있습니다.`,
      { opensAt: state.opensAt.toISOString() },
    );
  }
  if (state.phase === "closed") {
    throw new DomainError("ROOM_CLOSED", "수업 입장 가능 시간이 지났습니다.", {
      closedAt: state.closedAt.toISOString(),
    });
  }
}

const ALLOWED_TRANSITIONS: Record<LessonStatus, LessonStatus[]> = {
  scheduled: ["live", "canceled_by_student", "canceled_by_teacher", "no_show"],
  live: ["completed", "no_show"],
  completed: [],
  canceled_by_student: [],
  canceled_by_teacher: [],
  no_show: [],
};

export function canTransition(from: LessonStatus, to: LessonStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: LessonStatus, to: LessonStatus): void {
  if (!canTransition(from, to)) {
    throw new DomainError("ILLEGAL_TRANSITION", `수업 상태를 ${from}에서 ${to}(으)로 바꿀 수 없습니다.`, {
      from,
      to,
    });
  }
}

export interface CancellationOutcome {
  status: Extract<LessonStatus, "canceled_by_student" | "canceled_by_teacher">;
  refundMinutes: number;
  forfeitedMinutes: number;
  /** True when the student cancelled inside the free-cancellation window. */
  lateCancel: boolean;
}

/**
 * A teacher cancelling always refunds the student in full. A student cancelling at
 * least `FREE_CANCEL_HOURS` before the start also gets a full refund; later than
 * that, half the lesson is forfeited (rounded to whole 30-minute blocks in the
 * student's favour).
 */
export function cancellationOutcome(
  lesson: LessonTiming,
  canceledBy: "student" | "teacher",
  now: Date,
): CancellationOutcome {
  if (canceledBy === "teacher") {
    return {
      status: "canceled_by_teacher",
      refundMinutes: lesson.durationMinutes,
      forfeitedMinutes: 0,
      lateCancel: false,
    };
  }
  const hoursUntilStart = (lesson.startsAt.getTime() - now.getTime()) / (60 * MS_PER_MINUTE);
  if (hoursUntilStart >= FREE_CANCEL_HOURS) {
    return {
      status: "canceled_by_student",
      refundMinutes: lesson.durationMinutes,
      forfeitedMinutes: 0,
      lateCancel: false,
    };
  }
  const rawRefund = lesson.durationMinutes * LATE_CANCEL_REFUND_RATE;
  const refundMinutes =
    Math.ceil(rawRefund / LESSON_STEP_MINUTES) * LESSON_STEP_MINUTES;
  const clamped = Math.min(refundMinutes, lesson.durationMinutes);
  return {
    status: "canceled_by_student",
    refundMinutes: clamped,
    forfeitedMinutes: lesson.durationMinutes - clamped,
    lateCancel: true,
  };
}

/**
 * A student no-show consumes the lesson (teacher still gets paid); the student is
 * not refunded. Kept as its own function so the policy is visible in one place.
 */
export function noShowRefundMinutes(): number {
  return 0;
}

export const RUBRIC_KEYS = ["pronunciation", "fluency", "grammar", "vocabulary"] as const;

export function assertValidRubric(scores: Partial<RubricScores>): void {
  for (const key of RUBRIC_KEYS) {
    const value = scores[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      throw new DomainError("INVALID_RUBRIC", "평가 점수는 1~5 사이의 정수여야 합니다.", { key, value });
    }
  }
}

export function rubricAverage(scores: Partial<RubricScores>): number | null {
  const values = RUBRIC_KEYS.map((k) => scores[k]).filter((v): v is number => typeof v === "number");
  if (values.length === 0) return null;
  return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
}
