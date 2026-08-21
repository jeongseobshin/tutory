import {
  LESSON_MAX_MINUTES,
  LESSON_MIN_MINUTES,
  LESSON_STEP_MINUTES,
  MAX_SESSIONS_PER_WEEK,
  MAX_WEEKS,
  MIN_SESSIONS_PER_WEEK,
  MIN_WEEKS,
} from "./constants";
import { DomainError } from "./errors";
import type { LessonOccurrence, SlotProposal, WeeklyPlan } from "./types";

const DAY_MINUTES = 24 * 60;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

export interface AvailabilityWindow {
  /** 0 = Sunday … 6 = Saturday, in UTC. */
  weekday: number;
  /** Minutes from UTC midnight. */
  startMinute: number;
  /** Minutes from UTC midnight; must be greater than `startMinute`. */
  endMinute: number;
}

export interface BusyInterval {
  startsAt: Date;
  durationMinutes: number;
}

export function assertValidDuration(durationMinutes: number): void {
  if (!Number.isInteger(durationMinutes)) {
    throw new DomainError("INVALID_DURATION", "수업 시간은 분 단위 정수여야 합니다.", {
      durationMinutes,
    });
  }
  if (durationMinutes < LESSON_MIN_MINUTES) {
    throw new DomainError("INVALID_DURATION", `수업은 최소 ${LESSON_MIN_MINUTES}분부터 가능합니다.`, {
      durationMinutes,
    });
  }
  if (durationMinutes > LESSON_MAX_MINUTES) {
    throw new DomainError("INVALID_DURATION", `수업은 최대 ${LESSON_MAX_MINUTES}분까지 가능합니다.`, {
      durationMinutes,
    });
  }
  if (durationMinutes % LESSON_STEP_MINUTES !== 0) {
    throw new DomainError("INVALID_DURATION", `수업 시간은 ${LESSON_STEP_MINUTES}분 단위로만 추가할 수 있습니다.`, {
      durationMinutes,
    });
  }
}

export function assertValidSlot(slot: SlotProposal, durationMinutes: number): void {
  if (!Number.isInteger(slot.weekday) || slot.weekday < 0 || slot.weekday > 6) {
    throw new DomainError("INVALID_SLOT", "요일이 올바르지 않습니다.", { slot });
  }
  if (!Number.isInteger(slot.startMinute) || slot.startMinute < 0 || slot.startMinute >= DAY_MINUTES) {
    throw new DomainError("INVALID_SLOT", "시작 시각이 올바르지 않습니다.", { slot });
  }
  if (slot.startMinute % LESSON_STEP_MINUTES !== 0) {
    throw new DomainError("INVALID_SLOT", `시작 시각은 ${LESSON_STEP_MINUTES}분 단위여야 합니다.`, { slot });
  }
  if (slot.startMinute + durationMinutes > DAY_MINUTES) {
    throw new DomainError("INVALID_SLOT", "수업이 자정을 넘을 수 없습니다.", { slot, durationMinutes });
  }
}

export function assertValidPlan(plan: WeeklyPlan): void {
  assertValidDuration(plan.durationMinutes);

  if (plan.slots.length < MIN_SESSIONS_PER_WEEK || plan.slots.length > MAX_SESSIONS_PER_WEEK) {
    throw new DomainError(
      "INVALID_SESSIONS_PER_WEEK",
      `주당 수업 횟수는 ${MIN_SESSIONS_PER_WEEK}~${MAX_SESSIONS_PER_WEEK}회여야 합니다.`,
      { sessionsPerWeek: plan.slots.length },
    );
  }
  if (!Number.isInteger(plan.weeks) || plan.weeks < MIN_WEEKS || plan.weeks > MAX_WEEKS) {
    throw new DomainError("INVALID_WEEKS", `수업 기간은 ${MIN_WEEKS}~${MAX_WEEKS}주여야 합니다.`, {
      weeks: plan.weeks,
    });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.startDate) || Number.isNaN(Date.parse(`${plan.startDate}T00:00:00Z`))) {
    throw new DomainError("INVALID_SLOT", "시작일이 올바르지 않습니다.", { startDate: plan.startDate });
  }

  const seen = new Set<string>();
  for (const slot of plan.slots) {
    assertValidSlot(slot, plan.durationMinutes);
    const key = `${slot.weekday}:${slot.startMinute}`;
    if (seen.has(key)) {
      throw new DomainError("DUPLICATE_SLOT", "같은 요일·시간을 중복해서 신청할 수 없습니다.", { slot });
    }
    seen.add(key);
  }

  // Two slots on the same weekday must not overlap each other.
  const byDay = new Map<number, number[]>();
  for (const slot of plan.slots) {
    const list = byDay.get(slot.weekday) ?? [];
    list.push(slot.startMinute);
    byDay.set(slot.weekday, list);
  }
  for (const [weekday, starts] of byDay) {
    const sorted = [...starts].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (cur < prev + plan.durationMinutes) {
        throw new DomainError("DUPLICATE_SLOT", "같은 요일의 수업 시간이 서로 겹칩니다.", {
          weekday,
          first: prev,
          second: cur,
        });
      }
    }
  }
}

/** Total lesson minutes a plan will consume once accepted. */
export function planTotalMinutes(plan: WeeklyPlan): number {
  return plan.slots.length * plan.durationMinutes * plan.weeks;
}

/**
 * Turn a weekly plan into the concrete list of lessons it will create.
 * For each slot, the first occurrence is the earliest date on or after `startDate`
 * whose UTC weekday matches; later weeks are that date plus 7n days.
 */
export function expandWeeklyPlan(plan: WeeklyPlan): LessonOccurrence[] {
  assertValidPlan(plan);
  const anchor = Date.parse(`${plan.startDate}T00:00:00Z`);
  const anchorWeekday = new Date(anchor).getUTCDay();

  const out: LessonOccurrence[] = [];
  for (const slot of plan.slots) {
    const dayOffset = (slot.weekday - anchorWeekday + 7) % 7;
    for (let week = 0; week < plan.weeks; week += 1) {
      const startsAt = new Date(
        anchor + (dayOffset + week * 7) * MS_PER_DAY + slot.startMinute * MS_PER_MINUTE,
      );
      out.push({ startsAt, durationMinutes: plan.durationMinutes });
    }
  }
  out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return out;
}

export function occurrenceEnd(occurrence: LessonOccurrence): Date {
  return new Date(occurrence.startsAt.getTime() + occurrence.durationMinutes * MS_PER_MINUTE);
}

function overlaps(a: BusyInterval, b: BusyInterval): boolean {
  const aStart = a.startsAt.getTime();
  const aEnd = aStart + a.durationMinutes * MS_PER_MINUTE;
  const bStart = b.startsAt.getTime();
  const bEnd = bStart + b.durationMinutes * MS_PER_MINUTE;
  return aStart < bEnd && bStart < aEnd;
}

/** First occurrence that collides with an already-booked interval, or null. */
export function findConflict(
  occurrences: LessonOccurrence[],
  busy: BusyInterval[],
): { occurrence: LessonOccurrence; against: BusyInterval } | null {
  for (const occurrence of occurrences) {
    for (const interval of busy) {
      if (overlaps(occurrence, interval)) return { occurrence, against: interval };
    }
  }
  return null;
}

/** True when the occurrence fits entirely inside one of the teacher's weekly windows. */
export function fitsAvailability(
  occurrence: LessonOccurrence,
  windows: AvailabilityWindow[],
): boolean {
  const weekday = occurrence.startsAt.getUTCDay();
  const startMinute = occurrence.startsAt.getUTCHours() * 60 + occurrence.startsAt.getUTCMinutes();
  const endMinute = startMinute + occurrence.durationMinutes;
  return windows.some(
    (w) => w.weekday === weekday && startMinute >= w.startMinute && endMinute <= w.endMinute,
  );
}

/** Occurrences that fall outside every declared availability window. */
export function findUnavailable(
  occurrences: LessonOccurrence[],
  windows: AvailabilityWindow[],
): LessonOccurrence[] {
  if (windows.length === 0) return [];
  return occurrences.filter((o) => !fitsAvailability(o, windows));
}
