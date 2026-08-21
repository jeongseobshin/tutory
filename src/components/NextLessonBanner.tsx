"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ROOM_OPENS_BEFORE_MINUTES, roomState, formatMinutes } from "@/lib/domain";
import { formatWeekdayTime } from "@/lib/time";
import { cn } from "@/lib/cn";

export interface NextLesson {
  id: string;
  startsAt: string;
  durationMinutes: number;
  counterpartName: string;
}

function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}시간 ${m}분 후`;
  if (m > 0) return `${m}분 후`;
  return `${s}초 후`;
}

/**
 * A standing reminder of the next lesson, so neither side has to remember to
 * check a calendar. It only appears once the lesson is close enough to matter,
 * and turns into a join button when the room opens.
 */
export function NextLessonBanner({
  lesson,
  timezone,
  role,
}: {
  lesson: NextLesson;
  timezone: string;
  role: "student" | "teacher";
}) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!now) return null;

  const timing = { startsAt: new Date(lesson.startsAt), durationMinutes: lesson.durationMinutes };
  const state = roomState(timing, now);
  if (state.phase === "closed") return null;

  // Quiet until the lesson is within a few hours.
  const msUntilStart = timing.startsAt.getTime() - now.getTime();
  if (state.phase === "too_early" && msUntilStart > 4 * 3_600_000) return null;

  const open = state.phase === "open";

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 border-b px-4 py-2.5 text-sm",
        open
          ? "border-brand-600 bg-brand-600 text-white"
          : "border-app bg-brand-50 text-brand-900 dark:bg-brand-950 dark:text-brand-100",
      )}
    >
      <span aria-hidden>{open ? "🔴" : "⏰"}</span>
      <span className="min-w-0 flex-1">
        <strong>{lesson.counterpartName}</strong>
        {role === "student" ? " 선생님" : " 학생"}과의 수업 ·{" "}
        {formatMinutes(lesson.durationMinutes)} ·{" "}
        {open ? "지금 입장할 수 있습니다" : `${formatWeekdayTime(lesson.startsAt, timezone)} 시작`}
        {state.phase === "too_early" ? (
          <span className="ml-1 opacity-80">
            ({countdown(state.msUntilOpen)} 입장 가능 · 시작 {ROOM_OPENS_BEFORE_MINUTES}분 전부터)
          </span>
        ) : null}
      </span>
      <Link
        href={`/room/${lesson.id}`}
        className={cn(
          "shrink-0 rounded-full px-4 py-1.5 text-xs font-bold",
          open
            ? "bg-white text-brand-700 hover:bg-white/90"
            : "pointer-events-none bg-brand-600/20 text-brand-700 dark:text-brand-200",
        )}
        aria-disabled={!open}
        tabIndex={open ? undefined : -1}
      >
        {open ? "수업 입장" : "대기 중"}
      </Link>
    </div>
  );
}
