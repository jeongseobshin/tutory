import { describe, expect, it } from "vitest";
import { candidateSlots, groupByLocalWeekday } from "@/lib/booking-slots";
import { localSlotToUtc, utcSlotToLocal } from "@/lib/time";

describe("timezone slot conversion", () => {
  const reference = new Date("2026-09-07T00:00:00Z");

  it("round-trips a local slot through UTC", () => {
    for (const zone of ["Asia/Seoul", "America/New_York", "Europe/London", "UTC"]) {
      for (const weekday of [0, 3, 6]) {
        for (const minute of [0, 570, 1290]) {
          const utc = localSlotToUtc(weekday, minute, zone, reference);
          const back = utcSlotToLocal(utc.weekday, utc.startMinute, zone, reference);
          expect({ zone, ...back }).toEqual({ zone, weekday, minute });
        }
      }
    }
  });

  it("shifts the weekday when the zone offset crosses midnight", () => {
    // 23:00 Monday in Seoul (UTC+9) is 14:00 Monday UTC.
    expect(localSlotToUtc(1, 23 * 60, "Asia/Seoul", reference)).toEqual({
      weekday: 1,
      startMinute: 14 * 60,
    });
    // 01:00 Monday in Seoul is 16:00 Sunday UTC.
    expect(localSlotToUtc(1, 60, "Asia/Seoul", reference)).toEqual({
      weekday: 0,
      startMinute: 16 * 60,
    });
  });
});

describe("candidate slots", () => {
  const reference = new Date("2026-09-07T00:00:00Z");
  const windows = [{ weekday: 1, startMinute: 540, endMinute: 720 }]; // Mon 09:00-12:00 UTC

  it("offers every 30-minute start that fits the duration", () => {
    expect(candidateSlots(windows, 60, "UTC", reference).map((s) => s.startMinute)).toEqual([
      540, 570, 600, 630, 660,
    ]);
    expect(candidateSlots(windows, 120, "UTC", reference).map((s) => s.startMinute)).toEqual([
      540, 570, 600,
    ]);
    expect(candidateSlots(windows, 180, "UTC", reference)).toHaveLength(1);
    expect(candidateSlots(windows, 240, "UTC", reference)).toHaveLength(0);
  });

  it("labels each slot on the viewer's local day", () => {
    // Mon 09:00 UTC is Mon 18:00 in Seoul.
    const seoul = candidateSlots(windows, 60, "Asia/Seoul", reference);
    expect(seoul[0]).toMatchObject({ localWeekday: 1, localMinute: 18 * 60 });
    // ...and Mon 05:00 in New York (EDT, UTC-4).
    const ny = candidateSlots(windows, 60, "America/New_York", reference);
    expect(ny[0]).toMatchObject({ localWeekday: 1, localMinute: 5 * 60 });
  });

  it("de-duplicates overlapping windows", () => {
    const overlapping = [
      { weekday: 2, startMinute: 540, endMinute: 660 },
      { weekday: 2, startMinute: 600, endMinute: 720 },
    ];
    const slots = candidateSlots(overlapping, 60, "UTC", reference);
    expect(new Set(slots.map((s) => s.key)).size).toBe(slots.length);
  });

  it("groups slots by local weekday", () => {
    const grouped = groupByLocalWeekday(candidateSlots(windows, 60, "UTC", reference));
    expect([...grouped.keys()]).toEqual([1]);
    expect(grouped.get(1)).toHaveLength(5);
  });
});
