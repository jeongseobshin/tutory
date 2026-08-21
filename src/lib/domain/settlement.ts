import { DEFAULT_TEACHER_PAYOUT_KRW_PER_HOUR, MINUTES_PER_HOUR } from "./constants";
import { DomainError } from "./errors";
import { minutesToKrw, payoutKrw } from "./pricing";
import type { LessonStatus } from "./types";

export interface SettleableLesson {
  id: string;
  teacherId: string;
  studentId: string;
  startsAt: Date;
  durationMinutes: number;
  status: LessonStatus;
  /** Minutes actually spent in the room; falls back to the booked duration. */
  actualMinutes?: number | null;
}

export interface TeacherRate {
  teacherId: string;
  payoutKrwPerHour: number;
}

export interface TeacherSettlement {
  teacherId: string;
  lessonCount: number;
  studentCount: number;
  billableMinutes: number;
  payoutKrwPerHour: number;
  grossRevenueKrw: number;
  payoutKrw: number;
  platformMarginKrw: number;
  lessonIds: string[];
}

export interface SettlementPeriod {
  /** Inclusive. */
  from: Date;
  /** Exclusive. */
  to: Date;
}

/** Lessons the master actually owes a teacher for. */
export function isBillable(status: LessonStatus): boolean {
  return status === "completed" || status === "no_show";
}

/**
 * Minutes a teacher is paid for. A completed lesson pays for the time actually
 * taught, capped at the booked duration; a student no-show pays the full booking
 * because the teacher held the slot.
 */
export function billableMinutes(lesson: SettleableLesson): number {
  if (!isBillable(lesson.status)) return 0;
  if (lesson.status === "no_show") return lesson.durationMinutes;
  const actual = lesson.actualMinutes;
  if (typeof actual !== "number" || actual <= 0) return lesson.durationMinutes;
  return Math.min(actual, lesson.durationMinutes);
}

export function rateFor(teacherId: string, rates: TeacherRate[]): number {
  return (
    rates.find((r) => r.teacherId === teacherId)?.payoutKrwPerHour ??
    DEFAULT_TEACHER_PAYOUT_KRW_PER_HOUR
  );
}

function inPeriod(lesson: SettleableLesson, period: SettlementPeriod): boolean {
  const t = lesson.startsAt.getTime();
  return t >= period.from.getTime() && t < period.to.getTime();
}

/**
 * Group every billable lesson in the period by teacher and work out what the
 * master owes. `grossRevenueKrw` is what the student's credits were worth at the
 * 30,000원/시간 list price, so the margin is visible per teacher.
 */
export function settleTeachers(
  lessons: SettleableLesson[],
  period: SettlementPeriod,
  rates: TeacherRate[] = [],
): TeacherSettlement[] {
  const buckets = new Map<string, SettleableLesson[]>();
  for (const lesson of lessons) {
    if (!isBillable(lesson.status)) continue;
    if (!inPeriod(lesson, period)) continue;
    const list = buckets.get(lesson.teacherId) ?? [];
    list.push(lesson);
    buckets.set(lesson.teacherId, list);
  }

  const out: TeacherSettlement[] = [];
  for (const [teacherId, group] of buckets) {
    const minutes = group.reduce((sum, l) => sum + billableMinutes(l), 0);
    if (minutes <= 0) continue;
    const rate = rateFor(teacherId, rates);
    const gross = minutesToKrw(minutes);
    const payout = payoutKrw(minutes, rate);
    out.push({
      teacherId,
      lessonCount: group.length,
      studentCount: new Set(group.map((l) => l.studentId)).size,
      billableMinutes: minutes,
      payoutKrwPerHour: rate,
      grossRevenueKrw: gross,
      payoutKrw: payout,
      platformMarginKrw: gross - payout,
      lessonIds: group.map((l) => l.id).sort(),
    });
  }
  out.sort((a, b) => b.payoutKrw - a.payoutKrw || a.teacherId.localeCompare(b.teacherId));
  return out;
}

export interface SettlementSummary {
  teacherCount: number;
  lessonCount: number;
  billableMinutes: number;
  billableHours: number;
  grossRevenueKrw: number;
  payoutKrw: number;
  platformMarginKrw: number;
  marginRate: number;
}

export function summarize(settlements: TeacherSettlement[]): SettlementSummary {
  const gross = settlements.reduce((s, x) => s + x.grossRevenueKrw, 0);
  const payout = settlements.reduce((s, x) => s + x.payoutKrw, 0);
  const minutes = settlements.reduce((s, x) => s + x.billableMinutes, 0);
  return {
    teacherCount: settlements.length,
    lessonCount: settlements.reduce((s, x) => s + x.lessonCount, 0),
    billableMinutes: minutes,
    billableHours: Number((minutes / MINUTES_PER_HOUR).toFixed(2)),
    grossRevenueKrw: gross,
    payoutKrw: payout,
    platformMarginKrw: gross - payout,
    marginRate: gross === 0 ? 0 : Number(((gross - payout) / gross).toFixed(4)),
  };
}

export function assertNonEmptySettlement(settlements: TeacherSettlement[]): void {
  if (settlements.length === 0) {
    throw new DomainError("EMPTY_PAYOUT", "정산할 수업이 없습니다.", {});
  }
}

/** Calendar-month period in UTC, e.g. periodOf(2026, 8). */
export function periodOf(year: number, month1to12: number): SettlementPeriod {
  const from = new Date(Date.UTC(year, month1to12 - 1, 1));
  const to = new Date(Date.UTC(year, month1to12, 1));
  return { from, to };
}
