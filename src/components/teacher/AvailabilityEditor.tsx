"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { replaceAvailabilityAction } from "@/app/actions/teacher";
import { Alert, Button } from "@/components/ui";
import { WEEKDAY_LABELS_KO, localSlotToUtc, minuteLabel, utcSlotToLocal } from "@/lib/time";
import { LESSON_STEP_MINUTES, type AvailabilityWindow } from "@/lib/domain";
import { cn } from "@/lib/cn";

const SLOTS_PER_DAY = (24 * 60) / LESSON_STEP_MINUTES;

/** Key for a half-hour cell on the teacher's local calendar. */
function cellKey(weekday: number, minute: number) {
  return `${weekday}:${minute}`;
}

/**
 * A 7 x 48 grid of half-hour cells in the teacher's own timezone. On save each
 * selected cell is converted to the UTC weekday/minute pair the schema stores,
 * and consecutive cells are merged into windows.
 */
export function AvailabilityEditor({
  initial,
  timezone,
}: {
  initial: AvailabilityWindow[];
  timezone: string;
}) {
  const router = useRouter();

  const initialCells = useMemo(() => {
    const cells = new Set<string>();
    for (const window of initial) {
      for (let m = window.startMinute; m < window.endMinute; m += LESSON_STEP_MINUTES) {
        const local = utcSlotToLocal(window.weekday, m % 1440, timezone);
        cells.add(cellKey(local.weekday, local.minute));
      }
    }
    return cells;
  }, [initial, timezone]);

  const [cells, setCells] = useState<Set<string>>(initialCells);
  const [dragValue, setDragValue] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  // Only working hours are shown by default; the rest is behind a toggle so the
  // grid does not open at 48 rows tall.
  const [showAll, setShowAll] = useState(false);
  const firstSlot = showAll ? 0 : 12; // 06:00
  const lastSlot = showAll ? SLOTS_PER_DAY : 46; // 23:00

  function paint(weekday: number, minute: number, value: boolean) {
    setSaved(false);
    setCells((prev) => {
      const next = new Set(prev);
      const key = cellKey(weekday, minute);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function save() {
    setError(null);
    setSaved(false);

    // Convert every local cell to UTC, then merge runs into windows.
    const utcCells = new Set<string>();
    for (const key of cells) {
      const [weekday, minute] = key.split(":").map(Number);
      const utc = localSlotToUtc(weekday!, minute!, timezone);
      utcCells.add(cellKey(utc.weekday, utc.startMinute));
    }

    const windows: { weekday: number; startMinute: number; endMinute: number }[] = [];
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

    start(async () => {
      const result = await replaceAvailabilityAction(windows);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  }

  const totalHours = (cells.size * LESSON_STEP_MINUTES) / 60;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          드래그해서 수업 가능한 시간을 칠하세요. 주 {totalHours.toFixed(1)}시간 선택됨 · {timezone}{" "}
          기준
        </p>
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-sm font-semibold text-brand-600 hover:underline"
        >
          {showAll ? "06–23시만 보기" : "24시간 모두 보기"}
        </button>
      </div>

      <div
        className="overflow-x-auto"
        onPointerUp={() => setDragValue(null)}
        onPointerLeave={() => setDragValue(null)}
      >
        <div className="inline-grid grid-cols-[auto_repeat(7,minmax(38px,1fr))] gap-px">
          <span />
          {WEEKDAY_LABELS_KO.map((label) => (
            <span key={label} className="pb-1 text-center text-xs font-bold text-muted">
              {label}
            </span>
          ))}

          {Array.from({ length: lastSlot - firstSlot }, (_, i) => {
            const slot = firstSlot + i;
            const minute = slot * LESSON_STEP_MINUTES;
            return (
              <div key={slot} className="contents">
                <span className="pr-2 text-right font-mono text-[10px] leading-4 text-muted">
                  {minute % 60 === 0 ? minuteLabel(minute) : ""}
                </span>
                {WEEKDAY_LABELS_KO.map((_, weekday) => {
                  const on = cells.has(cellKey(weekday, minute));
                  return (
                    <button
                      key={weekday}
                      type="button"
                      aria-label={`${WEEKDAY_LABELS_KO[weekday]} ${minuteLabel(minute)} ${on ? "해제" : "선택"}`}
                      aria-pressed={on}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        const next = !on;
                        setDragValue(next);
                        paint(weekday, minute, next);
                      }}
                      onPointerEnter={() => {
                        if (dragValue !== null) paint(weekday, minute, dragValue);
                      }}
                      className={cn(
                        "h-4 w-full transition-colors",
                        minute % 60 === 0 ? "border-t border-app" : "",
                        on ? "bg-brand-500" : "surface-muted hover:bg-brand-200",
                      )}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">시간표를 저장했습니다.</Alert> : null}

      <div className="flex gap-2">
        <Button onClick={save} disabled={pending}>
          {pending ? "저장 중…" : "시간표 저장"}
        </Button>
        <Button variant="ghost" onClick={() => setCells(new Set())} disabled={pending}>
          모두 지우기
        </Button>
      </div>
    </div>
  );
}
