"use client";

import { useMemo } from "react";
import { candidateSlots, groupByLocalWeekday } from "@/lib/booking-slots";
import { MAX_SESSIONS_PER_WEEK, type AvailabilityWindow, type SlotProposal } from "@/lib/domain";
import { WEEKDAY_LABELS_KO, minuteLabel } from "@/lib/time";
import { cn } from "@/lib/cn";

/**
 * The weekly slot grid, shared by the student's booking form and the teacher's
 * counter-offer. Selection is held as UTC weekday/minute pairs — what the
 * database stores — while the labels are the viewer's own wall clock.
 */
export function SlotPicker({
  availability,
  durationMinutes,
  timezone,
  selected,
  onChange,
  max = MAX_SESSIONS_PER_WEEK,
}: {
  availability: AvailabilityWindow[];
  durationMinutes: number;
  timezone: string;
  selected: SlotProposal[];
  onChange: (next: SlotProposal[]) => void;
  max?: number;
}) {
  const slots = useMemo(
    () => candidateSlots(availability, durationMinutes, timezone),
    [availability, durationMinutes, timezone],
  );
  const grouped = useMemo(() => groupByLocalWeekday(slots), [slots]);
  const selectedKeys = useMemo(
    () => new Set(selected.map((s) => `${s.weekday}:${s.startMinute}`)),
    [selected],
  );

  if (slots.length === 0) {
    return (
      <p className="rounded-xl surface-muted px-4 py-3 text-sm text-muted">
        선택한 수업 길이에 맞는 빈 시간이 없습니다. 수업 시간을 줄여 보세요.
      </p>
    );
  }

  function toggle(weekday: number, startMinute: number) {
    const key = `${weekday}:${startMinute}`;
    if (selectedKeys.has(key)) {
      onChange(selected.filter((s) => `${s.weekday}:${s.startMinute}` !== key));
    } else if (selected.length < max) {
      onChange([...selected, { weekday, startMinute }]);
    }
  }

  return (
    <div className="space-y-3">
      {[...grouped.entries()]
        .sort(([a], [b]) => a - b)
        .map(([weekday, daySlots]) => (
          <div key={weekday} className="flex gap-3">
            <span className="w-8 shrink-0 pt-2 text-sm font-bold text-muted">
              {WEEKDAY_LABELS_KO[weekday]}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {daySlots.map((slot) => {
                const key = `${slot.weekday}:${slot.startMinute}`;
                const active = selectedKeys.has(key);
                const atLimit = !active && selected.length >= max;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={atLimit}
                    aria-pressed={active}
                    onClick={() => toggle(slot.weekday, slot.startMinute)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 font-mono text-xs transition-colors",
                      active
                        ? "border-brand-600 bg-brand-600 text-white"
                        : "border-app surface hover:border-brand-400",
                      atLimit && "cursor-not-allowed opacity-40",
                    )}
                  >
                    {minuteLabel(slot.localMinute)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
    </div>
  );
}
