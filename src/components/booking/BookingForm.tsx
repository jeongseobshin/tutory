"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  LESSON_MAX_MINUTES,
  LESSON_MIN_MINUTES,
  LESSON_STEP_MINUTES,
  MAX_SESSIONS_PER_WEEK,
  availableMinutes,
  formatKrw,
  formatMinutes,
  isDomainError,
  minutesToKrw,
  quoteBooking,
  type AvailabilityWindow,
  type BusyInterval,
  type SlotProposal,
  type Wallet,
} from "@/lib/domain";
import { SlotPicker } from "./SlotPicker";
import { isoDateIn } from "@/lib/time";
import { submitBookingAction } from "@/app/actions/booking";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

const DURATIONS = Array.from(
  { length: (LESSON_MAX_MINUTES - LESSON_MIN_MINUTES) / LESSON_STEP_MINUTES + 1 },
  (_, i) => LESSON_MIN_MINUTES + i * LESSON_STEP_MINUTES,
);

const WEEK_OPTIONS = [1, 2, 4, 8, 12];

export function BookingForm({
  teacherId,
  teacherName,
  availability,
  timezone,
  wallet,
  teacherBusy,
  studentBusy,
}: {
  teacherId: string;
  teacherName: string;
  availability: AvailabilityWindow[];
  timezone: string;
  wallet: Wallet;
  teacherBusy: BusyInterval[];
  studentBusy: BusyInterval[];
}) {
  const router = useRouter();
  const [durationMinutes, setDuration] = useState(60);
  const [weeks, setWeeks] = useState(4);
  const [startDate, setStartDate] = useState(() => isoDateIn(1));
  const [selectedSlots, setSelectedSlots] = useState<SlotProposal[]>([]);
  const [note, setNote] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const quote = useMemo(() => {
    if (selectedSlots.length === 0) return null;
    try {
      return {
        value: quoteBooking(
          { durationMinutes, weeks, startDate, slots: selectedSlots },
          {
            wallet,
            studentBusy,
            teacherBusy,
            teacherAvailability: availability,
            now: new Date(),
          },
        ),
        error: null as string | null,
        code: null as string | null,
      };
    } catch (e) {
      return {
        value: null,
        error: isDomainError(e) ? e.message : "일정을 확인해 주세요.",
        code: isDomainError(e) ? e.code : null,
      };
    }
  }, [selectedSlots, durationMinutes, weeks, startDate, wallet, studentBusy, teacherBusy, availability]);

  const totalMinutes = selectedSlots.length * durationMinutes * weeks;
  const shortfall = Math.max(0, totalMinutes - availableMinutes(wallet));

  function submit() {
    setServerError(null);
    start(async () => {
      const result = await submitBookingAction({
        teacherId,
        durationMinutes,
        weeks,
        startDate,
        slots: selectedSlots,
        note: note || undefined,
      });
      if (!result.ok) {
        setServerError(result.message);
        return;
      }
      router.push("/lessons?tab=requests");
      router.refresh();
    });
  }

  if (availability.length === 0) {
    return (
      <Alert tone="warn">
        {teacherName} 선생님이 아직 수업 가능 시간을 등록하지 않았습니다. 잠시 후 다시 확인해 주세요.
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Lesson length */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">1회당 수업 시간</h3>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                setDuration(minutes);
                // A slot that no longer fits the new length must not linger.
                setSelectedSlots([]);
              }}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                durationMinutes === minutes
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-app surface hover:surface-muted",
              )}
            >
              {formatMinutes(minutes)}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted">30분부터 30분 단위로 늘릴 수 있습니다.</p>
      </div>

      {/* 2. Weekly slots */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">
          희망 시간 (주 {selectedSlots.length}회 선택됨)
        </h3>
        <p className="mb-3 text-xs text-muted">
          시간은 {timezone} 기준으로 표시됩니다. 최대 주 {MAX_SESSIONS_PER_WEEK}회까지 선택할 수 있어요.
        </p>
        <SlotPicker
          availability={availability}
          durationMinutes={durationMinutes}
          timezone={timezone}
          selected={selectedSlots}
          onChange={(next) => {
            setServerError(null);
            setSelectedSlots(next);
          }}
        />
      </div>

      {/* 3. Duration of the arrangement */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">기간</h3>
          <div className="flex flex-wrap gap-2">
            {WEEK_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWeeks(w)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                  weeks === w
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-app surface hover:surface-muted",
                )}
              >
                {w}주
              </button>
            ))}
          </div>
        </div>
        <Field label="시작일" htmlFor="startDate">
          <Input
            id="startDate"
            type="date"
            value={startDate}
            min={isoDateIn(0)}
            max={isoDateIn(120)}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </Field>
      </div>

      <Field label="선생님께 남길 메모" htmlFor="note" hint="수업에서 다루고 싶은 내용을 알려주세요.">
        <Textarea
          id="note"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          placeholder="예) 회의에서 쓰는 표현 위주로 연습하고 싶어요."
        />
      </Field>

      {/* Summary */}
      <div className="rounded-xl surface-muted p-4">
        {selectedSlots.length === 0 ? (
          <p className="text-sm text-muted">희망 시간을 선택하면 차감될 수업시간이 계산됩니다.</p>
        ) : (
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">수업 구성</dt>
              <dd className="font-semibold">
                주 {selectedSlots.length}회 · 회당 {formatMinutes(durationMinutes)} · {weeks}주
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">총 수업 횟수</dt>
              <dd className="font-semibold">{selectedSlots.length * weeks}회</dd>
            </div>
            <div className="flex justify-between border-t border-app pt-1.5">
              <dt className="text-muted">차감될 수업시간</dt>
              <dd className="font-bold">
                {formatMinutes(totalMinutes)}
                <span className="ml-1 font-normal text-muted">
                  ({formatKrw(minutesToKrw(totalMinutes))} 상당)
                </span>
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">사용 가능한 잔여 시간</dt>
              <dd className={cn("font-semibold", shortfall > 0 && "text-red-600 dark:text-red-400")}>
                {formatMinutes(availableMinutes(wallet))}
              </dd>
            </div>
          </dl>
        )}
      </div>

      {quote?.error ? (
        <Alert tone={quote.code === "INSUFFICIENT_CREDIT" ? "warn" : "error"}>
          <p>{quote.error}</p>
          {quote.code === "INSUFFICIENT_CREDIT" ? (
            <Link href="/wallet" className="mt-1 inline-block font-semibold underline">
              {formatMinutes(shortfall)} 더 충전하러 가기 →
            </Link>
          ) : null}
        </Alert>
      ) : null}

      {serverError ? <Alert tone="error">{serverError}</Alert> : null}

      <Button
        size="lg"
        className="w-full"
        onClick={submit}
        disabled={pending || !quote?.value || selectedSlots.length === 0}
      >
        {pending ? "신청 중…" : "이 일정으로 수업 신청하기"}
      </Button>
      <p className="text-center text-xs text-muted">
        신청하면 수업시간이 예약(hold)되고, 선생님이 수락하는 순간 차감됩니다. 거절되거나 48시간 안에
        응답이 없으면 자동으로 반환됩니다.
      </p>
    </div>
  );
}
