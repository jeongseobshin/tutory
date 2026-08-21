import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Card, EmptyState, Stat } from "@/components/ui";
import { CreditAdjuster } from "@/components/master/CreditAdjuster";
import { MINUTES_PER_HOUR, formatKrw, formatMinutes } from "@/lib/domain";

export const metadata: Metadata = { title: "학생 관리" };
export const dynamic = "force-dynamic";

export default async function MasterStudentsPage() {
  await requireRole("master");
  const supabase = await createClient();

  const [{ data: students }, { data: wallets }, { data: orders }, { data: lessons }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, avatar_url, country, created_at")
        .eq("role", "student")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("wallets").select("*"),
      supabase.from("payment_orders").select("student_id, amount_krw").eq("status", "paid"),
      supabase
        .from("lessons")
        .select("student_id, duration_minutes, actual_minutes, status")
        .eq("status", "completed"),
    ]);

  const walletFor = new Map((wallets ?? []).map((w) => [w.student_id, w]));
  const spendFor = new Map<string, number>();
  for (const order of orders ?? []) {
    spendFor.set(order.student_id, (spendFor.get(order.student_id) ?? 0) + order.amount_krw);
  }
  const minutesFor = new Map<string, number>();
  for (const lesson of lessons ?? []) {
    const minutes = Math.min(lesson.actual_minutes ?? lesson.duration_minutes, lesson.duration_minutes);
    minutesFor.set(lesson.student_id, (minutesFor.get(lesson.student_id) ?? 0) + minutes);
  }

  const totalSpend = [...spendFor.values()].reduce((a, b) => a + b, 0);
  const totalUnused = (wallets ?? []).reduce((s, w) => s + w.balance_minutes, 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">학생 관리</h1>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="학생 수" value={`${(students ?? []).length}명`} />
        <Stat label="누적 결제" value={formatKrw(totalSpend)} />
        <Stat
          label="미사용 잔액"
          value={formatMinutes(totalUnused)}
          sub={`${(totalUnused / MINUTES_PER_HOUR).toFixed(1)}시간`}
        />
      </div>

      {(students ?? []).length === 0 ? (
        <Card>
          <EmptyState icon="🎓" title="등록된 학생이 없습니다" />
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="surface-muted text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">학생</th>
                  <th className="px-5 py-2.5 font-medium">수강 시간</th>
                  <th className="px-5 py-2.5 font-medium">잔여</th>
                  <th className="px-5 py-2.5 font-medium">예약 중</th>
                  <th className="px-5 py-2.5 text-right font-medium">누적 결제</th>
                  <th className="px-5 py-2.5 text-right font-medium">조정</th>
                </tr>
              </thead>
              <tbody>
                {(students ?? []).map((student) => {
                  const wallet = walletFor.get(student.id);
                  return (
                    <tr key={student.id} className="border-t border-app">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <Avatar name={student.full_name} src={student.avatar_url} size="sm" />
                          <span className="font-medium">{student.full_name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">{formatMinutes(minutesFor.get(student.id) ?? 0)}</td>
                      <td className="px-5 py-3">{formatMinutes(wallet?.balance_minutes ?? 0)}</td>
                      <td className="px-5 py-3">{formatMinutes(wallet?.reserved_minutes ?? 0)}</td>
                      <td className="px-5 py-3 text-right">
                        {formatKrw(spendFor.get(student.id) ?? 0)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <CreditAdjuster studentId={student.id} name={student.full_name} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
