import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Card, CardBody, EmptyState, LinkButton, Stat } from "@/components/ui";
import { LessonStatusBadge } from "@/components/lessons/StatusBadge";
import { CancelLessonButton, MarkNoShowButton } from "@/components/lessons/LessonActions";
import { StartLessonButton } from "@/components/booking/StartLessonButton";
import { MINUTES_PER_HOUR, formatKrw, formatMinutes, payoutKrw } from "@/lib/domain";
import { formatRelative, formatWeekdayTime } from "@/lib/time";

export const metadata: Metadata = { title: "내 일정" };
export const dynamic = "force-dynamic";

interface StudentLite {
  full_name: string;
  avatar_url: string | null;
}

export default async function TeacherSchedulePage() {
  const viewer = await requireRole("teacher");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const [{ data: upcoming }, { data: recent }, { data: monthLessons }] = await Promise.all([
    supabase
      .from("lessons")
      .select("*, profiles!lessons_student_id_fkey(full_name, avatar_url)")
      .eq("teacher_id", viewer.id)
      .in("status", ["scheduled", "live"])
      .order("starts_at", { ascending: true })
      .limit(60),
    supabase
      .from("lessons")
      .select("*, profiles!lessons_student_id_fkey(full_name, avatar_url)")
      .eq("teacher_id", viewer.id)
      .in("status", ["completed", "no_show", "canceled_by_student", "canceled_by_teacher"])
      .order("starts_at", { ascending: false })
      .limit(30),
    supabase
      .from("lessons")
      .select("duration_minutes, actual_minutes, status")
      .eq("teacher_id", viewer.id)
      .in("status", ["completed", "no_show"])
      .gte("starts_at", monthStart),
  ]);

  const rate = viewer.teacher?.payout_krw_per_hour ?? 18000;
  const monthMinutes = (monthLessons ?? []).reduce((sum, l) => {
    if (l.status === "no_show") return sum + l.duration_minutes;
    return sum + Math.min(l.actual_minutes ?? l.duration_minutes, l.duration_minutes);
  }, 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">내 일정</h1>
          <p className="mt-1 text-muted">{zone} 기준으로 표시됩니다.</p>
        </div>
        <LinkButton href="/teacher/requests" size="sm" variant="secondary">
          수업 신청 보기
        </LinkButton>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="예정된 수업" value={`${(upcoming ?? []).length}회`} />
        <Stat
          label="이번 달 수업 시간"
          value={`${(monthMinutes / MINUTES_PER_HOUR).toFixed(1)}시간`}
        />
        <Stat label="이번 달 예상 정산" value={formatKrw(payoutKrw(monthMinutes, rate))} />
        <Stat label="누적 수업" value={`${viewer.teacher?.lessons_taught ?? 0}회`} />
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">예정된 수업</h2>
        {(upcoming ?? []).length === 0 ? (
          <Card>
            <EmptyState
              icon="📅"
              title="예정된 수업이 없습니다"
              description="학생의 신청을 수락하면 여기에 표시됩니다."
            />
          </Card>
        ) : (
          (upcoming ?? []).map((lesson) => {
            const student = lesson.profiles as unknown as StudentLite | null;
            const canNoShow =
              new Date(lesson.starts_at).getTime() + 15 * 60_000 < Date.now() &&
              lesson.status === "scheduled";
            return (
              <Card key={lesson.id}>
                <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <Avatar name={student?.full_name ?? "학생"} src={student?.avatar_url} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{student?.full_name ?? "학생"}</p>
                      <LessonStatusBadge status={lesson.status} />
                    </div>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatWeekdayTime(lesson.starts_at, zone)} ·{" "}
                      {formatMinutes(lesson.duration_minutes)} · {formatRelative(lesson.starts_at)}
                    </p>
                  </div>
                  <div className="w-full space-y-2 sm:w-56">
                    <StartLessonButton
                      lessonId={lesson.id}
                      startsAtIso={lesson.starts_at}
                      durationMinutes={lesson.duration_minutes}
                      status={lesson.status}
                      timezone={zone}
                      label="수업 시작"
                    />
                    <div className="flex justify-center gap-2">
                      {canNoShow ? <MarkNoShowButton lessonId={lesson.id} /> : null}
                      <CancelLessonButton
                        lessonId={lesson.id}
                        startsAtIso={lesson.starts_at}
                        durationMinutes={lesson.duration_minutes}
                        role="teacher"
                      />
                    </div>
                  </div>
                </CardBody>
              </Card>
            );
          })
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">지난 수업</h2>
        {(recent ?? []).length === 0 ? (
          <Card>
            <EmptyState title="지난 수업이 없습니다" />
          </Card>
        ) : (
          (recent ?? []).map((lesson) => {
            const student = lesson.profiles as unknown as StudentLite | null;
            return (
              <Link key={lesson.id} href={`/lessons/${lesson.id}`} className="block">
                <Card className="transition-colors hover:surface-muted">
                  <CardBody className="flex items-center gap-3 p-4">
                    <Avatar name={student?.full_name ?? "학생"} src={student?.avatar_url} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{student?.full_name ?? "학생"}</p>
                      <p className="text-xs text-muted">
                        {formatWeekdayTime(lesson.starts_at, zone)}
                        {lesson.actual_minutes
                          ? ` · ${formatMinutes(lesson.actual_minutes)} 진행`
                          : ""}
                      </p>
                    </div>
                    <LessonStatusBadge status={lesson.status} />
                    <span className="text-muted" aria-hidden>
                      →
                    </span>
                  </CardBody>
                </Card>
              </Link>
            );
          })
        )}
      </section>
    </div>
  );
}
