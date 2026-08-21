import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, CardHeader, EmptyState, Stat } from "@/components/ui";
import { MINUTES_PER_HOUR, formatKrw, payoutKrw } from "@/lib/domain";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: "정산" };
export const dynamic = "force-dynamic";

const PAYOUT_LABELS = {
  draft: { label: "정산 예정", tone: "amber" },
  approved: { label: "승인됨", tone: "blue" },
  paid: { label: "지급 완료", tone: "brand" },
} as const;

export default async function TeacherEarningsPage() {
  const viewer = await requireRole("teacher");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;
  const rate = viewer.teacher?.payout_krw_per_hour ?? 18000;

  const [{ data: payouts }, { data: settled }, { data: taught }] = await Promise.all([
    supabase
      .from("payouts")
      .select("*")
      .eq("teacher_id", viewer.id)
      .order("period_start", { ascending: false }),
    supabase.from("payout_lessons").select("lesson_id"),
    supabase
      .from("lessons")
      .select("id, duration_minutes, actual_minutes, status")
      .eq("teacher_id", viewer.id)
      .in("status", ["completed", "no_show"]),
  ]);

  const settledIds = new Set((settled ?? []).map((r) => r.lesson_id));
  // Anything taught but not yet attached to a payout is still owed.
  const pendingMinutes = (taught ?? [])
    .filter((l) => !settledIds.has(l.id))
    .reduce(
      (sum, l) =>
        sum +
        (l.status === "no_show"
          ? l.duration_minutes
          : Math.min(l.actual_minutes ?? l.duration_minutes, l.duration_minutes)),
      0,
    );

  const totalPaid = (payouts ?? [])
    .filter((p) => p.status === "paid")
    .reduce((s, p) => s + p.amount_krw, 0);
  const totalPending = (payouts ?? [])
    .filter((p) => p.status !== "paid")
    .reduce((s, p) => s + p.amount_krw, 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">정산</h1>
        <p className="mt-1 text-muted">
          시간당 {formatKrw(rate)} 기준으로 관리자가 정산합니다.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="지급 완료" value={formatKrw(totalPaid)} />
        <Stat label="정산 대기" value={formatKrw(totalPending)} />
        <Stat
          label="미정산 수업"
          value={formatKrw(payoutKrw(pendingMinutes, rate))}
          sub={`${(pendingMinutes / MINUTES_PER_HOUR).toFixed(1)}시간`}
        />
        <Stat label="누적 수업" value={`${viewer.teacher?.lessons_taught ?? 0}회`} />
      </div>

      <Card>
        <CardHeader title="정산 내역" />
        {(payouts ?? []).length === 0 ? (
          <EmptyState
            icon="💰"
            title="아직 정산 내역이 없습니다"
            description="수업이 끝나면 관리자가 기간별로 정산합니다."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="surface-muted text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">기간</th>
                  <th className="px-5 py-2.5 font-medium">수업</th>
                  <th className="px-5 py-2.5 font-medium">시간</th>
                  <th className="px-5 py-2.5 text-right font-medium">정산액</th>
                  <th className="px-5 py-2.5 font-medium">상태</th>
                </tr>
              </thead>
              <tbody>
                {(payouts ?? []).map((payout) => {
                  const meta = PAYOUT_LABELS[payout.status];
                  return (
                    <tr key={payout.id} className="border-t border-app">
                      <td className="px-5 py-3">
                        {formatDate(payout.period_start, zone)} –{" "}
                        {formatDate(payout.period_end, zone)}
                      </td>
                      <td className="px-5 py-3">{payout.lesson_count}회</td>
                      <td className="px-5 py-3">
                        {(payout.billable_minutes / MINUTES_PER_HOUR).toFixed(1)}시간
                      </td>
                      <td className="px-5 py-3 text-right font-semibold">
                        {formatKrw(payout.amount_krw)}
                      </td>
                      <td className="px-5 py-3">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
