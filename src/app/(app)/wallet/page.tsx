import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, CardBody, CardHeader, EmptyState, Stat } from "@/components/ui";
import { TopupPanel } from "@/components/wallet/TopupPanel";
import { availableMethods, isMockMode, PAYMENT_METHOD_LABELS } from "@/lib/payments";
import { availableMinutes, formatKrw, formatMinutes } from "@/lib/domain";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "결제" };
export const dynamic = "force-dynamic";

const REASON_LABELS: Record<string, string> = {
  topup: "충전",
  booking_hold: "수업 신청 예약",
  hold_release: "예약 해제",
  lesson_charge: "수업 확정 차감",
  cancel_refund: "취소 환불",
  admin_adjustment: "관리자 조정",
};

const ORDER_STATUS: Record<string, { label: string; tone: "brand" | "amber" | "red" | "neutral" }> = {
  paid: { label: "결제 완료", tone: "brand" },
  pending: { label: "대기 중", tone: "amber" },
  failed: { label: "실패", tone: "red" },
  canceled: { label: "취소됨", tone: "neutral" },
  refunded: { label: "환불됨", tone: "neutral" },
};

export default async function WalletPage() {
  const viewer = await requireRole("student");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const [{ data: ledger }, { data: orders }, { data: holds }] = await Promise.all([
    supabase
      .from("credit_ledger")
      .select("*")
      .eq("student_id", viewer.id)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("payment_orders")
      .select("*")
      .eq("student_id", viewer.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("booking_requests")
      .select("id, total_minutes")
      .eq("student_id", viewer.id)
      .in("status", ["pending", "countered"]),
  ]);

  const wallet = viewer.wallet ?? { balance_minutes: 0, reserved_minutes: 0 };
  const spendable = availableMinutes({
    balanceMinutes: wallet.balance_minutes,
    reservedMinutes: wallet.reserved_minutes,
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">결제</h1>
        <p className="mt-1 text-muted">
          수업시간을 미리 충전해 두고, 수업이 확정될 때마다 차감합니다.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="사용 가능한 시간" value={formatMinutes(spendable)} />
        <Stat
          label="예약 중"
          value={formatMinutes(wallet.reserved_minutes)}
          sub={`신청 ${(holds ?? []).length}건`}
        />
        <Stat label="총 보유" value={formatMinutes(wallet.balance_minutes)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="수업시간 충전" />
            <CardBody>
              <TopupPanel methods={availableMethods()} mockMode={isMockMode()} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="결제 내역" />
            {(orders ?? []).length === 0 ? (
              <EmptyState title="결제 내역이 없습니다" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="surface-muted text-left text-xs text-muted">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">일시</th>
                      <th className="px-5 py-2.5 font-medium">수단</th>
                      <th className="px-5 py-2.5 font-medium">시간</th>
                      <th className="px-5 py-2.5 text-right font-medium">금액</th>
                      <th className="px-5 py-2.5 font-medium">상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(orders ?? []).map((order) => {
                      const meta = ORDER_STATUS[order.status] ?? ORDER_STATUS.pending!;
                      return (
                        <tr key={order.id} className="border-t border-app">
                          <td className="px-5 py-3">{formatDateTime(order.created_at, zone)}</td>
                          <td className="px-5 py-3">{PAYMENT_METHOD_LABELS[order.method]}</td>
                          <td className="px-5 py-3">{order.hours}시간</td>
                          <td className="px-5 py-3 text-right">{formatKrw(order.amount_krw)}</td>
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

        <Card className="lg:sticky lg:top-20 lg:self-start">
          <CardHeader title="수업시간 사용 내역" />
          <CardBody className="max-h-[600px] space-y-3 overflow-y-auto">
            {(ledger ?? []).length === 0 ? (
              <p className="text-sm text-muted">아직 내역이 없습니다.</p>
            ) : (
              (ledger ?? []).map((entry) => {
                const delta = entry.delta_minutes || entry.delta_reserved_minutes;
                const isSpend = entry.delta_minutes < 0 || entry.delta_reserved_minutes > 0;
                return (
                  <div key={entry.id} className="flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {REASON_LABELS[entry.reason] ?? entry.reason}
                      </p>
                      <p className="text-xs text-muted">
                        {formatDateTime(entry.created_at, zone)}
                        {entry.memo ? ` · ${entry.memo}` : ""}
                      </p>
                    </div>
                    <span
                      className={
                        isSpend
                          ? "shrink-0 font-semibold text-muted"
                          : "shrink-0 font-semibold text-brand-600 dark:text-brand-400"
                      }
                    >
                      {delta > 0 ? "+" : ""}
                      {formatMinutes(Math.abs(delta))}
                    </span>
                  </div>
                );
              })
            )}
          </CardBody>
        </Card>
      </div>

      <p className="text-center text-sm text-muted">
        수업 취소·환불 정책은{" "}
        <Link href="/lessons" className="underline">
          내 수업
        </Link>{" "}
        에서 각 수업의 취소 버튼을 눌러 확인할 수 있습니다.
      </p>
    </div>
  );
}
