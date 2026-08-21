import type { AvailabilityWindow } from "@/lib/domain";
import { LESSON_STEP_MINUTES } from "@/lib/domain";
import { utcSlotToLocal } from "@/lib/time";

export interface CandidateSlot {
  /** UTC weekday/minute — what the database stores. */
  weekday: number;
  startMinute: number;
  /** The same instant on the viewer's wall clock, for display. */
  localWeekday: number;
  localMinute: number;
  key: string;
}

/**
 * Every 30-minute start time a lesson of `durationMinutes` could occupy inside
 * the teacher's declared windows, labelled with the viewer's local weekday and
 * time. A window that straddles midnight in the viewer's zone therefore shows
 * up on the right local day rather than the UTC one.
 */
export function candidateSlots(
  windows: AvailabilityWindow[],
  durationMinutes: number,
  zone: string,
  reference: Date = new Date(),
): CandidateSlot[] {
  const out: CandidateSlot[] = [];
  const seen = new Set<string>();

  for (const window of windows) {
    for (
      let minute = window.startMinute;
      minute + durationMinutes <= window.endMinute;
      minute += LESSON_STEP_MINUTES
    ) {
      const key = `${window.weekday}:${minute}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const local = utcSlotToLocal(window.weekday, minute, zone, reference);
      out.push({
        weekday: window.weekday,
        startMinute: minute,
        localWeekday: local.weekday,
        localMinute: local.minute,
        key,
      });
    }
  }

  out.sort((a, b) => a.localWeekday - b.localWeekday || a.localMinute - b.localMinute);
  return out;
}

export function groupByLocalWeekday(slots: CandidateSlot[]): Map<number, CandidateSlot[]> {
  const map = new Map<number, CandidateSlot[]>();
  for (const slot of slots) {
    const list = map.get(slot.localWeekday) ?? [];
    list.push(slot);
    map.set(slot.localWeekday, list);
  }
  return map;
}
