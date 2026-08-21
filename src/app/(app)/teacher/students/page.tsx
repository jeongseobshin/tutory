import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Card, CardBody, EmptyState } from "@/components/ui";
import { MINUTES_PER_HOUR, formatMinutes } from "@/lib/domain";
import { formatWeekdayTime } from "@/lib/time";

export const metadata: Metadata = { title: "학생" };
export const dynamic = "force-dynamic";

export default async function TeacherStudentsPage() {
  const viewer = await requireRole("teacher");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const { data: lessons } = await supabase
    .from("lessons")
    .select("*, profiles!lessons_student_id_fkey(full_name, avatar_url, country)")
    .eq("teacher_id", viewer.id)
    .order("starts_at", { ascending: false })
    .limit(500);

  const byStudent = new Map<
    string,
    {
      name: string;
      avatar: string | null;
      country: string | null;
      completed: number;
      minutes: number;
      upcoming: number;
      lastAt: string | null;
      nextAt: string | null;
    }
  >();

  const now = Date.now();
  for (const lesson of lessons ?? []) {
    const profile = lesson.profiles as unknown as {
      full_name: string;
      avatar_url: string | null;
      country: string | null;
    } | null;
    const entry = byStudent.get(lesson.student_id) ?? {
      name: profile?.full_name ?? "학생",
      avatar: profile?.avatar_url ?? null,
      country: profile?.country ?? null,
      completed: 0,
      minutes: 0,
      upcoming: 0,
      lastAt: null as string | null,
      nextAt: null as string | null,
    };

    if (lesson.status === "completed") {
      entry.completed += 1;
      entry.minutes += Math.min(lesson.actual_minutes ?? lesson.duration_minutes, lesson.duration_minutes);
      if (!entry.lastAt || lesson.starts_at > entry.lastAt) entry.lastAt = lesson.starts_at;
    }
    if (lesson.status === "scheduled" || lesson.status === "live") {
      if (new Date(lesson.starts_at).getTime() > now) {
        entry.upcoming += 1;
        if (!entry.nextAt || lesson.starts_at < entry.nextAt) entry.nextAt = lesson.starts_at;
      }
    }
    byStudent.set(lesson.student_id, entry);
  }

  const rows = [...byStudent.entries()].sort((a, b) => b[1].minutes - a[1].minutes);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">학생</h1>
        <p className="mt-1 text-muted">
          지금까지 {rows.length}명의 학생과{" "}
          {(rows.reduce((s, [, r]) => s + r.minutes, 0) / MINUTES_PER_HOUR).toFixed(1)}시간 수업했습니다.
        </p>
      </header>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon="🎓" title="아직 학생이 없습니다" description="첫 신청을 수락해 보세요." />
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map(([studentId, row]) => (
            <Card key={studentId}>
              <CardBody className="flex flex-wrap items-center gap-4">
                <Avatar name={row.name} src={row.avatar} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{row.name}</p>
                  <p className="text-sm text-muted">
                    완료 {row.completed}회 · 총 {formatMinutes(row.minutes)}
                    {row.country ? ` · ${row.country}` : ""}
                  </p>
                  {row.nextAt ? (
                    <p className="mt-0.5 text-xs text-brand-600 dark:text-brand-400">
                      다음 수업 {formatWeekdayTime(row.nextAt, zone)}
                    </p>
                  ) : row.lastAt ? (
                    <p className="mt-0.5 text-xs text-muted">
                      마지막 수업 {formatWeekdayTime(row.lastAt, zone)}
                    </p>
                  ) : null}
                </div>
                <Link
                  href={`/teacher/schedule`}
                  className="text-sm font-semibold text-brand-600 hover:underline"
                >
                  일정 보기 →
                </Link>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
