import { LESSON_STEP_MINUTES, type AvailabilityWindow } from "@/lib/domain";
import { localSlotToUtc, utcSlotToLocal } from "@/lib/time";

/**
 * Conversion between the teacher's local half-hour grid and the UTC windows the
 * database stores. Kept out of the editor component so the arithmetic — which
 * is where timezone bugs hide — can be tested directly.
 */

export const SLOTS_PER_DAY = (24 * 60) / LESSON_STEP_MINUTES;

export function cellKey(weekday: number, minute: number): string {
  return `${weekday}:${minute}`;
}

export function parseCellKey(key: string): { weekday: number; minute: number } {
  const [weekday, minute] = key.split(":").map(Number);
  return { weekday: weekday!, minute: minute! };
}

/** UTC windows to the set of half-hour cells the teacher sees on their calendar. */
export function windowsToCells(
  windows: AvailabilityWindow[],
  timezone: string,
  reference: Date = new Date(),
): Set<string> {
  const cells = new Set<string>();
  for (const window of windows) {
    for (let minute = window.startMinute; minute < window.endMinute; minute += LESSON_STEP_MINUTES) {
      const local = utcSlotToLocal(window.weekday, minute % (24 * 60), timezone, reference);
      cells.add(cellKey(local.weekday, local.minute));
    }
  }
  return cells;
}

/**
 * The inverse: local cells back to UTC, with consecutive half-hours merged into
 * as few windows as possible. A run that reaches the end of a UTC day stops
 * there — the next day continues as its own window, which is exactly how the
 * schema models it.
 */
export function cellsToWindows(
  cells: Iterable<string>,
  timezone: string,
  reference: Date = new Date(),
): AvailabilityWindow[] {
  const utcCells = new Set<string>();
  for (const key of cells) {
    const { weekday, minute } = parseCellKey(key);
    const utc = localSlotToUtc(weekday, minute, timezone, reference);
    utcCells.add(cellKey(utc.weekday, utc.startMinute));
  }

  const windows: AvailabilityWindow[] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    let runStart: number | null = null;
    for (let slot = 0; slot <= SLOTS_PER_DAY; slot += 1) {
      const minute = slot * LESSON_STEP_MINUTES;
      const on = slot < SLOTS_PER_DAY && utcCells.has(cellKey(weekday, minute));
      if (on && runStart === null) runStart = minute;
      if (!on && runStart !== null) {
        windows.push({ weekday, startMinute: runStart, endMinute: minute });
        runStart = null;
      }
    }
  }
  return windows;
}

/** Total hours a set of windows covers, for the "주 N시간" readout. */
export function windowHours(windows: AvailabilityWindow[]): number {
  const minutes = windows.reduce((sum, w) => sum + (w.endMinute - w.startMinute), 0);
  return Number((minutes / 60).toFixed(1));
}
