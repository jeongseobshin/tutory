import { describe, expect, it } from "vitest";
import { cellKey, cellsToWindows, windowHours, windowsToCells } from "./availability";
import type { AvailabilityWindow } from "@/lib/domain";

const reference = new Date("2026-09-07T00:00:00Z");

function sortWindows(windows: AvailabilityWindow[]) {
  return [...windows].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
}

describe("availability grid", () => {
  it("merges consecutive cells into one window", () => {
    const cells = ["1:540", "1:570", "1:600", "1:660"].map((k) => k);
    expect(sortWindows(cellsToWindows(cells, "UTC", reference))).toEqual([
      { weekday: 1, startMinute: 540, endMinute: 630 },
      { weekday: 1, startMinute: 660, endMinute: 690 },
    ]);
  });

  it("round-trips windows through the local grid", () => {
    const windows: AvailabilityWindow[] = [
      { weekday: 1, startMinute: 0, endMinute: 240 },
      { weekday: 3, startMinute: 540, endMinute: 720 },
      { weekday: 5, startMinute: 1200, endMinute: 1440 },
    ];
    for (const zone of ["UTC", "Asia/Seoul", "America/New_York", "Europe/London"]) {
      const cells = windowsToCells(windows, zone, reference);
      const back = sortWindows(cellsToWindows(cells, zone, reference));
      expect({ zone, back }).toEqual({ zone, back: sortWindows(windows) });
    }
  });

  it("splits a window that crosses midnight UTC into two days", () => {
    // 21:00-01:00 in Seoul is 12:00-16:00 UTC — no split.
    const seoulEvening = cellsToWindows(
      Array.from({ length: 8 }, (_, i) => cellKey(1, 21 * 60 + i * 30)),
      "Asia/Seoul",
      reference,
    );
    expect(sortWindows(seoulEvening)).toEqual([{ weekday: 1, startMinute: 720, endMinute: 960 }]);

    // 08:00-10:00 in Seoul is 23:00 Sunday - 01:00 Monday UTC, which the schema
    // stores as two windows either side of midnight.
    const seoulMorning = cellsToWindows(
      Array.from({ length: 4 }, (_, i) => cellKey(1, 8 * 60 + i * 30)),
      "Asia/Seoul",
      reference,
    );
    expect(sortWindows(seoulMorning)).toEqual([
      { weekday: 0, startMinute: 1380, endMinute: 1440 },
      { weekday: 1, startMinute: 0, endMinute: 60 },
    ]);
  });

  it("shows a teacher their own hours, not UTC", () => {
    // Stored 00:00-04:00 UTC Monday = 09:00-13:00 Monday in Seoul.
    const cells = windowsToCells(
      [{ weekday: 1, startMinute: 0, endMinute: 240 }],
      "Asia/Seoul",
      reference,
    );
    expect([...cells].sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => cellKey(1, 9 * 60 + i * 30)).sort(),
    );
  });

  it("produces nothing for an empty grid", () => {
    expect(cellsToWindows([], "Asia/Seoul", reference)).toEqual([]);
    expect(windowsToCells([], "Asia/Seoul", reference).size).toBe(0);
  });

  it("sums the selected hours", () => {
    expect(
      windowHours([
        { weekday: 1, startMinute: 0, endMinute: 240 },
        { weekday: 3, startMinute: 540, endMinute: 570 },
      ]),
    ).toBe(4.5);
  });
});
