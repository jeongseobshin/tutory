"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { counterBookingAction, respondToBookingAction } from "@/app/actions/booking";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { SlotPicker } from "./SlotPicker";
import {
  LESSON_MAX_MINUTES,
  LESSON_MIN_MINUTES,
  LESSON_STEP_MINUTES,
  formatMinutes,
  type AvailabilityWindow,
  type SlotProposal,
} from "@/lib/domain";
import { isoDateIn } from "@/lib/time";
import { cn } from "@/lib/cn";

const DURATIONS = Array.from(
  { length: (LESSON_MAX_MINUTES - LESSON_MIN_MINUTES) / LESSON_STEP_MINUTES + 1 },
  (_, i) => LESSON_MIN_MINUTES + i * LESSON_STEP_MINUTES,
);

type Mode = "idle" | "declining" | "countering";

export function RequestActions({
  requestId,
  availability,
  timezone,
  initialDuration,
  initialWeeks,
  initialStartDate,
  initialSlots,
}: {
  requestId: string;
  availability: AvailabilityWindow[];
  timezone: string;
  initialDuration: number;
  initialWeeks: number;
  initialStartDate: string;
  initialSlots: SlotProposal[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // The counter-offer starts from what the student asked for, so the teacher
  // only has to change the part that does not work.
  const [duration, setDuration] = useState(initialDuration);
  const [weeks, setWeeks] = useState(initialWeeks);
  const [startDate, setStartDate] = useState(initialStartDate);
  const [slots, setSlots] = useState<SlotProposal[]>(initialSlots);

  function respond(accept: boolean) {
    setError(null);
    start(async () => {
      const result = await respondToBookingAction(requestId, accept, note);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  function sendCounter() {
    setError(null);
    start(async () => {
      const result = await counterBookingAction({
        requestId,
        durationMinutes: duration,
        weeks,
        startDate,
        slots,
        note: note || undefined,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMode("idle");
      router.refresh();
    });
  }

  if (mode === "countering") {
    const totalMinutes = slots.length * duration * weeks;
    return (
      <div className="w-full space-y-3 rounded-xl surface-muted p-4 sm:basis-full">
        <p className="text-sm font-semibold">다른 시간을 제안합니다</p>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">1회당 수업 시간</p>
          <div className="flex flex-wrap gap-1.5">
            {DURATIONS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                onClick={() => {
                  setDuration(minutes);
                  setSlots([]);
                }}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold",
                  duration === minutes
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-app surface",
                )}
              >
                {formatMinutes(minutes)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">
            제안할 시간 (주 {slots.length}회 · {timezone})
          </p>
          <SlotPicker
            availability={availability}
            durationMinutes={duration}
            timezone={timezone}
            selected={slots}
            onChange={setSlots}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field label="기간(주)" htmlFor={`weeks-${requestId}`}>
            <Input
              id={`weeks-${requestId}`}
              type="number"
              min={1}
              max={12}
              value={weeks}
              onChange={(e) => setWeeks(Number(e.target.value))}
            />
          </Field>
          <Field label="시작일" htmlFor={`start-${requestId}`}>
            <Input
              id={`start-${requestId}`}
              type="date"
              min={isoDateIn(0)}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </Field>
        </div>

        <Textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="왜 이 시간을 제안하는지 알려주세요"
          className="text-sm"
        />

        <p className="text-xs text-muted">
          학생이 수락하면 {formatMinutes(totalMinutes)}이 차감됩니다. 제안하는 순간 학생의 기존
          예약은 해제되고, 수락 전까지는 아무것도 차감되지 않습니다.
        </p>

        <div className="flex gap-2">
          <Button size="sm" disabled={pending || slots.length === 0} onClick={sendCounter}>
            {pending ? "보내는 중…" : "제안 보내기"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setMode("idle")}>
            돌아가기
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-2 sm:w-64">
      {error ? <Alert tone="error">{error}</Alert> : null}

      {mode === "declining" ? (
        <>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="거절 사유 (학생에게 전달됩니다)"
            className="text-sm"
          />
          <div className="flex gap-2">
            <Button variant="danger" size="sm" disabled={pending} onClick={() => respond(false)}>
              {pending ? "처리 중…" : "거절하기"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setMode("idle")}>
              돌아가기
            </Button>
          </div>
        </>
      ) : (
        <>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="학생에게 남길 메시지 (선택)"
            className="text-sm"
          />
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" disabled={pending} onClick={() => respond(true)}>
              {pending ? "처리 중…" : "수락"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setMode("countering")}>
              다른 시간 제안
            </Button>
          </div>
          <Button variant="ghost" size="sm" className="w-full" onClick={() => setMode("declining")}>
            거절
          </Button>
        </>
      )}
    </div>
  );
}
