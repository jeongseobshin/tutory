import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Badge, Card, CardBody, EmptyState } from "@/components/ui";
import { TeacherRateEditor } from "@/components/master/PayoutControls";
import { MINUTES_PER_HOUR, formatKrw, minutesToKrw, payoutKrw } from "@/lib/domain";

export const metadata: Metadata = { title: "선생님 관리" };
export const dynamic = "force-dynamic";

export default async function MasterTeachersPage() {
  await requireRole("master");
  const supabase = await createClient();

  const [{ data: teachers }, { data: lessons }] = await Promise.all([
    supabase
      .from("teacher_profiles")
      .select("*, profiles!teacher_profiles_id_fkey(full_name, avatar_url, country)")
      .order("lessons_taught", { ascending: false }),
    supabase
      .from("lessons")
      .select("teacher_id, duration_minutes, actual_minutes, status")
      .in("status", ["completed", "no_show"]),
  ]);

  const minutesByTeacher = new Map<string, number>();
  for (const lesson of lessons ?? []) {
    const minutes =
      lesson.status === "no_show"
        ? lesson.duration_minutes
        : Math.min(lesson.actual_minutes ?? lesson.duration_minutes, lesson.duration_minutes);
    minutesByTeacher.set(lesson.teacher_id, (minutesByTeacher.get(lesson.teacher_id) ?? 0) + minutes);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">선생님 관리</h1>
        <p className="mt-1 text-muted">
          공개 여부와 시간당 정산 단가를 설정합니다. 학생 결제가는 시간당{" "}
          {formatKrw(minutesToKrw(MINUTES_PER_HOUR))}로 고정입니다.
        </p>
      </header>

      {(teachers ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="🧑‍🏫" title="등록된 선생님이 없습니다" />
        </Card>
      ) : (
        <div className="space-y-3">
          {(teachers ?? []).map((teacher) => {
            const profile = teacher.profiles as unknown as {
              full_name: string;
              avatar_url: string | null;
              country: string | null;
            } | null;
            const minutes = minutesByTeacher.get(teacher.id) ?? 0;
            const gross = minutesToKrw(minutes);
            const cost = payoutKrw(minutes, teacher.payout_krw_per_hour);
            return (
              <Card key={teacher.id}>
                <CardBody className="flex flex-col gap-4 lg:flex-row lg:items-center">
                  <Avatar name={profile?.full_name ?? "선생님"} src={profile?.avatar_url} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{profile?.full_name ?? "선생님"}</p>
                      <Badge tone={teacher.is_published ? "brand" : "neutral"}>
                        {teacher.is_published ? "공개 중" : "비공개"}
                      </Badge>
                      {teacher.rating_count > 0 ? (
                        <span className="text-xs text-muted">
                          ⭐ {Number(teacher.rating_avg).toFixed(1)} ({teacher.rating_count})
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-sm text-muted">
                      {teacher.headline || "소개 미작성"}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      수업 {teacher.lessons_taught}회 · {(minutes / MINUTES_PER_HOUR).toFixed(1)}시간 ·
                      매출 {formatKrw(gross)} · 정산 {formatKrw(cost)} · 마진{" "}
                      {formatKrw(gross - cost)}
                    </p>
                  </div>
                  <TeacherRateEditor
                    teacherId={teacher.id}
                    rate={teacher.payout_krw_per_hour}
                    published={teacher.is_published}
                  />
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
