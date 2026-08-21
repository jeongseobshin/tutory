"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ROOM_OPENS_BEFORE_MINUTES, roomState, type LessonStatus } from "@/lib/domain";
import { startLessonAction } from "@/app/actions/lesson";
import { Alert, Button } from "@/components/ui";
import { formatWeekdayTime } from "@/lib/time";

function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}시간 ${m}분 후`;
  if (m > 0) return `${m}분 ${String(s).padStart(2, "0")}초 후`;
  return `${s}초 후`;
}

/**
 * The "수업 시작" button on a teacher's profile. It becomes live
 * ROOM_OPENS_BEFORE_MINUTES before the lesson and ticks every second, so the
 * student does not have to reload to see it unlock.
 */
export function StartLessonButton({
  lessonId,
  startsAtIso,
  durationMinutes,
  status,
  timezone,
  label = "수업 시작",
}: {
  lessonId: string;
  startsAtIso: string;
  durationMinutes: number;
  status: LessonStatus;
  timezone: string;
  label?: string;
}) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Set on the client only, so the server render and first paint agree.
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const timing = { startsAt: new Date(startsAtIso), durationMinutes };
  const state = now ? roomState(timing, now) : null;
  const joinable = state?.phase === "open" && (status === "scheduled" || status === "live");

  function enter() {
    setError(null);
    start(async () => {
      const result = await startLessonAction(lessonId);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.push(`/room/${lessonId}`);
    });
  }

  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" onClick={enter} disabled={!joinable || pending}>
        {pending ? "입장 중…" : joinable ? label : "아직 입장할 수 없습니다"}
      </Button>

      {state?.phase === "too_early" ? (
        <p className="text-center text-xs text-muted">
          {formatWeekdayTime(timing.startsAt, timezone)} 시작 · {countdown(state.msUntilOpen)} 입장
          가능 (시작 {ROOM_OPENS_BEFORE_MINUTES}분 전부터)
        </p>
      ) : null}
      {state?.phase === "open" ? (
        <p className="text-center text-xs text-brand-600 dark:text-brand-400">
          지금 입장할 수 있습니다
        </p>
      ) : null}
      {state?.phase === "closed" ? (
        <p className="text-center text-xs text-muted">입장 가능 시간이 지났습니다.</p>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
