import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Stat } from "@/components/ui";
import { GeneratePayoutsForm, PayoutStatusButtons } from "@/components/master/PayoutControls";
import { MINUTES_PER_HOUR, formatKrw } from "@/lib/domain";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: "정산 관리" };
export const dynamic = "force-dynamic";

const PAYOUT_LABELS = {
  draft: { label: "정산 예정", tone: "amber" },
  approved: { label: "승인됨", tone: "blue" },
  paid: { label: "지급 완료", tone: "brand" },
} as const;

function firstOfMonth(offset: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
    .toISOString()
    .slice(0, 10);
}

export default async function MasterPayoutsPage() {
  const viewer = await requireRole("master");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const [{ data: payouts }, { data: settled }, { data: taught }, { data: rates }] =
    await Promise.all([
      supabase
        .from("payouts")
        .select("*, profiles!payouts_teacher_id_fkey(full_name, avatar_url)")
        .order("period_start", { ascending: false })
        .order("amount_krw", { ascending: false }),
      supabase.from("payout_lessons").select("lesson_id"),
      supabase
        .from("lessons")
        .select("id, teacher_id, duration_minutes, actual_minutes, status")
        .in("status", ["completed", "no_show"]),
      supabase.from("teacher_profiles").select("id, payout_krw_per_hour"),
    ]);

  const settledIds = new Set((settled ?? []).map((r) => r.lesson_id));
  const rateFor = new Map((rates ?? []).map((r) => [r.id, r.payout_krw_per_hour]));

  // Everything taught but not yet attached to a payout.
  let pendingMinutes = 0;
  let pendingCost = 0;
  for (const lesson of taught ?? []) {
    if (settledIds.has(lesson.id)) continue;
    const minutes =
      lesson.status === "no_show"
        ? lesson.duration_minutes
        : Math.min(lesson.actual_minutes ?? lesson.duration_minutes, lesson.duration_minutes);
    pendingMinutes += minutes;
    pendingCost += Math.round((minutes / MINUTES_PER_HOUR) * (rateFor.get(lesson.teacher_id) ?? 18000));
  }

  const totalPaid = (payouts ?? [])
    .filter((p) => p.status === "paid")
    .reduce((s, p) => s + p.amount_krw, 0);
  const totalUnpaid = (payouts ?? [])
    .filter((p) => p.status !== "paid")
    .reduce((s, p) => s + p.amount_krw, 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">정산 관리</h1>
        <p className="mt-1 text-muted">
          기간별로 선생님이 진행한 수업 시간을 집계해 정산 내역을 만듭니다.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat
          label="미집계 수업"
          value={formatKrw(pendingCost)}
          sub={`${(pendingMinutes / MINUTES_PER_HOUR).toFixed(1)}시간`}
        />
        <Stat label="승인·대기" value={formatKrw(totalUnpaid)} />
        <Stat label="지급 완료" value={formatKrw(totalPaid)} />
      </div>

      <Card>
        <CardHeader title="정산 내역 생성" description="기본값은 지난달 전체입니다." />
        <CardBody>
          <GeneratePayoutsForm defaultStart={firstOfMonth(-1)} defaultEnd={firstOfMonth(0)} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="정산 내역" />
        {(payouts ?? []).length === 0 ? (
          <EmptyState icon="💰" title="아직 생성된 정산 내역이 없습니다" />
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {(payouts ?? []).map((payout) => {
              const teacher = payout.profiles as unknown as {
                full_name: string;
                avatar_url: string | null;
              } | null;
              const meta = PAYOUT_LABELS[payout.status];
              return (
                <div key={payout.id} className="flex flex-wrap items-center gap-4 p-5">
                  <Avatar name={teacher?.full_name ?? "선생님"} src={teacher?.avatar_url} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{teacher?.full_name ?? "선생님"}</p>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <p className="text-xs text-muted">
                      {formatDate(payout.period_start, zone)} – {formatDate(payout.period_end, zone)} ·{" "}
                      {payout.lesson_count}회 · 학생 {payout.student_count}명 ·{" "}
                      {(payout.billable_minutes / MINUTES_PER_HOUR).toFixed(1)}시간 ·{" "}
                      시간당 {formatKrw(payout.payout_krw_per_hour)}
                    </p>
                    <p className="text-xs text-muted">
                      매출 {formatKrw(payout.gross_revenue_krw)} · 마진{" "}
                      {formatKrw(payout.platform_margin_krw)}
                    </p>
                  </div>
                  <p className="text-lg font-bold">{formatKrw(payout.amount_krw)}</p>
                  <PayoutStatusButtons payoutId={payout.id} status={payout.status} />
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
