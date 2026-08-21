import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Card, CardBody, EmptyState, LinkButton } from "@/components/ui";
import { LessonStatusBadge, RequestStatusBadge } from "@/components/lessons/StatusBadge";
import {
  CancelLessonButton,
  CounterOfferActions,
  WithdrawRequestButton,
} from "@/components/lessons/LessonActions";
import { StartLessonButton } from "@/components/booking/StartLessonButton";
import { availableMinutes, formatMinutes } from "@/lib/domain";
import { WEEKDAY_LABELS_KO, formatRelative, formatWeekdayTime, minuteLabel, utcSlotToLocal } from "@/lib/time";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "내 수업" };
export const dynamic = "force-dynamic";

const TABS = [
  { key: "upcoming", label: "예정된 수업" },
  { key: "requests", label: "신청 내역" },
  { key: "past", label: "지난 수업" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

interface TeacherLite {
  full_name: string;
  avatar_url: string | null;
}

export default async function LessonsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const active: TabKey = TABS.some((t) => t.key === tab) ? (tab as TabKey) : "upcoming";
  const viewer = await requireRole("student");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;
  const nowIso = new Date().toISOString();

  const [{ data: upcoming }, { data: requests }, { data: past }, { data: wallet }] =
    await Promise.all([
    supabase
      .from("lessons")
      .select("*, profiles!lessons_teacher_id_fkey(full_name, avatar_url)")
      .eq("student_id", viewer.id)
      .in("status", ["scheduled", "live"])
      .order("starts_at", { ascending: true }),
    supabase
      .from("booking_requests")
      .select("*, profiles!booking_requests_teacher_id_fkey(full_name, avatar_url)")
      .eq("student_id", viewer.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("lessons")
      .select("*, profiles!lessons_teacher_id_fkey(full_name, avatar_url)")
      .eq("student_id", viewer.id)
      .in("status", ["completed", "no_show", "canceled_by_student", "canceled_by_teacher"])
      .lt("starts_at", nowIso)
      .order("starts_at", { ascending: false })
      .limit(120),
      supabase.from("wallets").select("*").eq("student_id", viewer.id).maybeSingle(),
    ]);

  const spendable = wallet
    ? availableMinutes({
        balanceMinutes: wallet.balance_minutes,
        reservedMinutes: wallet.reserved_minutes,
      })
    : 0;

  // Grouped by teacher so a student can revisit everything one tutor covered.
  const byTeacher = new Map<string, { teacher: TeacherLite; lessons: NonNullable<typeof past> }>();
  for (const lesson of past ?? []) {
    const teacher = lesson.profiles as unknown as TeacherLite | null;
    const entry = byTeacher.get(lesson.teacher_id) ?? {
      teacher: teacher ?? { full_name: "선생님", avatar_url: null },
      lessons: [] as NonNullable<typeof past>,
    };
    entry.lessons.push(lesson);
    byTeacher.set(lesson.teacher_id, entry);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">내 수업</h1>
        <LinkButton href="/teachers" size="sm" variant="secondary">
          선생님 찾기
        </LinkButton>
      </header>

      <nav className="flex gap-1 border-b border-app">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/lessons?tab=${t.key}`}
            className={cn(
              "border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors",
              active === t.key
                ? "border-brand-600 text-brand-700 dark:text-brand-300"
                : "border-transparent text-muted hover:text-[var(--text)]",
            )}
          >
            {t.label}
            {t.key === "requests" &&
            (requests ?? []).some((r) => r.status === "pending" || r.status === "countered") ? (
              <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />
            ) : null}
          </Link>
        ))}
      </nav>

      {active === "upcoming" ? (
        (upcoming ?? []).length === 0 ? (
          <Card>
            <EmptyState
              icon="📅"
              title="예정된 수업이 없습니다"
              description="선생님을 골라 원하는 시간을 제안해 보세요."
              action={<LinkButton href="/teachers">선생님 찾기</LinkButton>}
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {(upcoming ?? []).map((lesson) => {
              const teacher = lesson.profiles as unknown as TeacherLite | null;
              return (
                <Card key={lesson.id}>
                  <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <Avatar name={teacher?.full_name ?? "선생님"} src={teacher?.avatar_url} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/teachers/${lesson.teacher_id}`}
                          className="font-semibold hover:underline"
                        >
                          {teacher?.full_name ?? "선생님"}
                        </Link>
                        <LessonStatusBadge status={lesson.status} />
                      </div>
                      <p className="mt-0.5 text-sm text-muted">
                        {formatWeekdayTime(lesson.starts_at, zone)} ·{" "}
                        {formatMinutes(lesson.duration_minutes)} ·{" "}
                        {formatRelative(lesson.starts_at)}
                      </p>
                    </div>
                    <div className="w-full space-y-2 sm:w-56">
                      <StartLessonButton
                        lessonId={lesson.id}
                        startsAtIso={lesson.starts_at}
                        durationMinutes={lesson.duration_minutes}
                        status={lesson.status}
                        timezone={zone}
                      />
                      <div className="flex justify-center">
                        <CancelLessonButton
                          lessonId={lesson.id}
                          startsAtIso={lesson.starts_at}
                          durationMinutes={lesson.duration_minutes}
                          role="student"
                        />
                      </div>
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {active === "requests" ? (
        (requests ?? []).length === 0 ? (
          <Card>
            <EmptyState icon="📮" title="신청 내역이 없습니다" />
          </Card>
        ) : (
          <div className="space-y-3">
            {(requests ?? []).map((request) => {
              const teacher = request.profiles as unknown as TeacherLite | null;
              const slots = (request.slots as { weekday: number; startMinute: number }[]) ?? [];
              return (
                <Card key={request.id}>
                  <CardBody className="flex flex-col gap-4 sm:flex-row">
                    <Avatar name={teacher?.full_name ?? "선생님"} src={teacher?.avatar_url} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/teachers/${request.teacher_id}`}
                          className="font-semibold hover:underline"
                        >
                          {teacher?.full_name ?? "선생님"}
                        </Link>
                        <RequestStatusBadge status={request.status} />
                      </div>
                      <p className="mt-0.5 text-sm text-muted">
                        주 {slots.length}회 · 회당 {formatMinutes(request.duration_minutes)} ·{" "}
                        {request.weeks}주 · 총 {formatMinutes(request.total_minutes)}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-2 font-mono text-xs text-muted">
                        {slots.map((slot, i) => {
                          const local = utcSlotToLocal(slot.weekday, slot.startMinute, zone);
                          return (
                            <span key={i}>
                              {WEEKDAY_LABELS_KO[local.weekday]} {minuteLabel(local.minute)}
                            </span>
                          );
                        })}
                      </p>
                      {request.student_note ? (
                        <p className="mt-1.5 text-sm">“{request.student_note}”</p>
                      ) : null}
                      {request.teacher_note ? (
                        <p className="mt-1.5 rounded-lg surface-muted px-3 py-2 text-sm">
                          선생님: {request.teacher_note}
                        </p>
                      ) : null}
                      {request.status === "countered" ? (
                        <p className="mt-1.5 text-xs text-brand-600 dark:text-brand-400">
                          선생님이 위 시간을 대신 제안했습니다. 수락하면{" "}
                          {formatMinutes(request.total_minutes)}이 차감됩니다.
                        </p>
                      ) : null}
                      {request.status === "pending" ? (
                        <p className="mt-1.5 text-xs text-muted">
                          응답 기한 {formatRelative(request.expires_at)}
                        </p>
                      ) : null}
                    </div>
                    {request.status === "countered" ? (
                      <CounterOfferActions
                        requestId={request.id}
                        totalMinutes={request.total_minutes}
                        availableMinutes={spendable}
                      />
                    ) : request.status === "pending" ? (
                      <WithdrawRequestButton requestId={request.id} />
                    ) : null}
                  </CardBody>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {active === "past" ? (
        byTeacher.size === 0 ? (
          <Card>
            <EmptyState
              icon="📚"
              title="지난 수업이 없습니다"
              description="수업이 끝나면 선생님별로 피드백과 자료가 여기에 모입니다."
            />
          </Card>
        ) : (
          <div className="space-y-6">
            {[...byTeacher.entries()].map(([teacherId, { teacher, lessons }]) => (
              <section key={teacherId} className="space-y-3">
                <div className="flex items-center gap-3">
                  <Avatar name={teacher.full_name} src={teacher.avatar_url} size="sm" />
                  <Link href={`/teachers/${teacherId}`} className="font-bold hover:underline">
                    {teacher.full_name}
                  </Link>
                  <span className="text-sm text-muted">
                    {lessons.filter((l) => l.status === "completed").length}회 수강
                  </span>
                </div>
                <div className="space-y-2">
                  {lessons.map((lesson) => (
                    <Link key={lesson.id} href={`/lessons/${lesson.id}`} className="block">
                      <Card className="transition-colors hover:surface-muted">
                        <CardBody className="flex items-center gap-3 p-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">
                              {formatWeekdayTime(lesson.starts_at, zone)}
                            </p>
                            <p className="text-xs text-muted">
                              {lesson.topic ?? `${formatMinutes(lesson.duration_minutes)} 수업`}
                            </p>
                          </div>
                          <LessonStatusBadge status={lesson.status} />
                          <span className="text-muted" aria-hidden>
                            →
                          </span>
                        </CardBody>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
