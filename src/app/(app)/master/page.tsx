import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader, Stat } from "@/components/ui";
import { LessonStatusBadge } from "@/components/lessons/StatusBadge";
import { MINUTES_PER_HOUR, formatKrw, minutesToKrw, payoutKrw } from "@/lib/domain";
import { formatWeekdayTime } from "@/lib/time";

export const metadata: Metadata = { title: "관리자 대시보드" };
export const dynamic = "force-dynamic";

export default async function MasterDashboard() {
  const viewer = await requireRole("master");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const [
    { count: studentCount },
    { count: teacherCount },
    { data: monthLessons },
    { data: paidOrders },
    { data: upcoming },
    { data: payouts },
    { data: rates },
  ] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "student"),
    supabase.from("teacher_profiles").select("id", { count: "exact", head: true }),
    supabase
      .from("lessons")
      .select("teacher_id, duration_minutes, actual_minutes, status")
      .in("status", ["completed", "no_show"])
      .gte("starts_at", monthStart),
    supabase.from("payment_orders").select("amount_krw").eq("status", "paid"),
    supabase
      .from("lessons")
      .select("*, profiles!lessons_teacher_id_fkey(full_name)")
      .in("status", ["scheduled", "live"])
      .gte("starts_at", now.toISOString())
      .order("starts_at", { ascending: true })
      .limit(8),
    supabase.from("payouts").select("amount_krw, status"),
    supabase.from("teacher_profiles").select("id, payout_krw_per_hour"),
  ]);

  const rateFor = new Map((rates ?? []).map((r) => [r.id, r.payout_krw_per_hour]));

  const monthMinutes = (monthLessons ?? []).reduce(
    (sum, l) =>
      sum +
      (l.status === "no_show"
        ? l.duration_minutes
        : Math.min(l.actual_minutes ?? l.duration_minutes, l.duration_minutes)),
    0,
  );
  const monthCost = (monthLessons ?? []).reduce((sum, l) => {
    const minutes =
      l.status === "no_show"
        ? l.duration_minutes
        : Math.min(l.actual_minutes ?? l.duration_minutes, l.duration_minutes);
    return sum + payoutKrw(minutes, rateFor.get(l.teacher_id) ?? 18000);
  }, 0);

  const grossRevenue = (paidOrders ?? []).reduce((s, o) => s + o.amount_krw, 0);
  const unpaidPayouts = (payouts ?? [])
    .filter((p) => p.status !== "paid")
    .reduce((s, p) => s + p.amount_krw, 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">관리자 대시보드</h1>
        <p className="mt-1 text-muted">플랫폼 전체 현황과 정산을 관리합니다.</p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="학생" value={`${studentCount ?? 0}명`} />
        <Stat label="선생님" value={`${teacherCount ?? 0}명`} />
        <Stat label="누적 결제액" value={formatKrw(grossRevenue)} />
        <Stat label="미지급 정산" value={formatKrw(unpaidPayouts)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="이번 달" />
          <CardBody>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">수업 시간</dt>
                <dd className="font-semibold">
                  {(monthMinutes / MINUTES_PER_HOUR).toFixed(1)}시간
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">수업 매출 (정가 환산)</dt>
                <dd className="font-semibold">{formatKrw(minutesToKrw(monthMinutes))}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">선생님 정산 예정</dt>
                <dd className="font-semibold">{formatKrw(monthCost)}</dd>
              </div>
              <div className="flex justify-between border-t border-app pt-2">
                <dt className="font-semibold">플랫폼 마진</dt>
                <dd className="font-bold">
                  {formatKrw(minutesToKrw(monthMinutes) - monthCost)}
                  <span className="ml-1.5 text-xs font-normal text-muted">
                    {monthMinutes > 0
                      ? `${(((minutesToKrw(monthMinutes) - monthCost) / minutesToKrw(monthMinutes)) * 100).toFixed(0)}%`
                      : ""}
                  </span>
                </dd>
              </div>
            </dl>
            <Link
              href="/master/payouts"
              className="mt-4 inline-block text-sm font-semibold text-brand-600 hover:underline"
            >
              정산 관리로 이동 →
            </Link>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="다가오는 수업" />
          <CardBody className="space-y-2">
            {(upcoming ?? []).length === 0 ? (
              <p className="text-sm text-muted">예정된 수업이 없습니다.</p>
            ) : (
              (upcoming ?? []).map((lesson) => {
                const teacher = lesson.profiles as unknown as { full_name: string } | null;
                return (
                  <div key={lesson.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{teacher?.full_name ?? "선생님"}</p>
                      <p className="text-xs text-muted">
                        {formatWeekdayTime(lesson.starts_at, zone)} · {lesson.duration_minutes}분
                      </p>
                    </div>
                    <LessonStatusBadge status={lesson.status} />
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
