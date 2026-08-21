import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Alert, Avatar, Card, CardBody, EmptyState, LinkButton } from "@/components/ui";
import { RequestStatusBadge } from "@/components/lessons/StatusBadge";
import { RequestActions } from "@/components/booking/RequestActions";
import { formatMinutes, minutesToKrw, payoutKrw, type AvailabilityWindow } from "@/lib/domain";
import { WEEKDAY_LABELS_KO, formatDate, formatRelative, minuteLabel, utcSlotToLocal } from "@/lib/time";
import { formatKrw } from "@/lib/domain";

export const metadata: Metadata = { title: "수업 신청" };
export const dynamic = "force-dynamic";

export default async function TeacherRequestsPage() {
  const viewer = await requireRole("teacher");
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const [{ data: requests }, { data: availability }] = await Promise.all([
    supabase
      .from("booking_requests")
      .select("*, profiles!booking_requests_student_id_fkey(full_name, avatar_url, country)")
      .eq("teacher_id", viewer.id)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase.from("teacher_availability").select("*").eq("teacher_id", viewer.id),
  ]);

  const pending = (requests ?? []).filter((r) => r.status === "pending");
  // A counter-offer sits with the student, so it is shown as awaiting them.
  const awaitingStudent = (requests ?? []).filter((r) => r.status === "countered");
  const answered = (requests ?? []).filter(
    (r) => r.status !== "pending" && r.status !== "countered",
  );
  const windows: AvailabilityWindow[] = (availability ?? []).map((row) => ({
    weekday: row.weekday,
    startMinute: row.start_minute,
    endMinute: row.end_minute,
  }));
  const rate = viewer.teacher?.payout_krw_per_hour ?? 18000;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">수업 신청</h1>
        <p className="mt-1 text-muted">
          학생이 제안한 일정을 수락하면 수업이 확정되고 학생의 수업시간이 차감됩니다.
        </p>
      </header>

      {!viewer.teacher?.is_published ? (
        <Alert tone="warn">
          프로필이 아직 공개되지 않아 학생이 찾을 수 없습니다.{" "}
          <Link href="/teacher/profile" className="font-semibold underline">
            프로필을 완성하고 공개하기 →
          </Link>
        </Alert>
      ) : (availability ?? []).length === 0 ? (
        <Alert tone="warn">
          수업 가능 시간이 등록되지 않았습니다.{" "}
          <Link href="/teacher/profile" className="font-semibold underline">
            시간표 등록하기 →
          </Link>
        </Alert>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">응답 대기 {pending.length}건</h2>
        {pending.length === 0 ? (
          <Card>
            <EmptyState icon="📭" title="새로운 신청이 없습니다" />
          </Card>
        ) : (
          pending.map((request) => {
            const student = request.profiles as unknown as {
              full_name: string;
              avatar_url: string | null;
              country: string | null;
            } | null;
            const slots = (request.slots as { weekday: number; startMinute: number }[]) ?? [];
            const lessonCount = slots.length * request.weeks;
            return (
              <Card key={request.id}>
                {/* Wrapping matters: the counter-offer form takes a full row of
                    its own rather than squeezing the request details. */}
                <CardBody className="flex flex-col gap-4 sm:flex-row sm:flex-wrap">
                  <Avatar name={student?.full_name ?? "학생"} src={student?.avatar_url} size="lg" />
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{student?.full_name ?? "학생"}</p>
                      <RequestStatusBadge status={request.status} />
                      <span className="text-xs text-muted">
                        {formatRelative(request.created_at)} 신청
                      </span>
                    </div>

                    <p className="mt-1 text-sm">
                      주 {slots.length}회 · 회당 {formatMinutes(request.duration_minutes)} ·{" "}
                      {request.weeks}주 · 총 {lessonCount}회 ({formatMinutes(request.total_minutes)})
                    </p>
                    <p className="mt-1 flex flex-wrap gap-x-3 font-mono text-xs text-muted">
                      {slots.map((slot, i) => {
                        const local = utcSlotToLocal(slot.weekday, slot.startMinute, zone);
                        return (
                          <span key={i}>
                            {WEEKDAY_LABELS_KO[local.weekday]} {minuteLabel(local.minute)}
                          </span>
                        );
                      })}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {formatDate(request.start_date, zone)}부터 · 예상 정산{" "}
                      {formatKrw(payoutKrw(request.total_minutes, rate))} (학생 결제{" "}
                      {formatKrw(minutesToKrw(request.total_minutes))})
                    </p>

                    {request.student_note ? (
                      <p className="mt-2 rounded-lg surface-muted px-3 py-2 text-sm">
                        “{request.student_note}”
                      </p>
                    ) : null}

                    <p className="mt-2 text-xs text-muted">
                      응답 기한 {formatRelative(request.expires_at)} · 기한이 지나면 자동으로
                      만료되고 학생의 시간이 반환됩니다.
                    </p>
                  </div>

                  <RequestActions
                    requestId={request.id}
                    availability={windows}
                    timezone={zone}
                    initialDuration={request.duration_minutes}
                    initialWeeks={request.weeks}
                    initialStartDate={request.start_date}
                    initialSlots={slots}
                  />
                </CardBody>
              </Card>
            );
          })
        )}
      </section>

      {awaitingStudent.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">학생 응답 대기 {awaitingStudent.length}건</h2>
          {awaitingStudent.map((request) => {
            const student = request.profiles as unknown as { full_name: string } | null;
            const slots = (request.slots as { weekday: number; startMinute: number }[]) ?? [];
            return (
              <Card key={request.id}>
                <CardBody className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{student?.full_name ?? "학생"}</p>
                    <p className="text-xs text-muted">
                      내가 제안한 일정 · 주 {slots.length}회 ·{" "}
                      {formatMinutes(request.duration_minutes)} · {request.weeks}주 · 응답 기한{" "}
                      {formatRelative(request.expires_at)}
                    </p>
                  </div>
                  <RequestStatusBadge status={request.status} />
                </CardBody>
              </Card>
            );
          })}
        </section>
      ) : null}

      {answered.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">지난 신청</h2>
          {answered.map((request) => {
            const student = request.profiles as unknown as { full_name: string } | null;
            const slots = (request.slots as { weekday: number; startMinute: number }[]) ?? [];
            return (
              <Card key={request.id}>
                <CardBody className="flex items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{student?.full_name ?? "학생"}</p>
                    <p className="text-xs text-muted">
                      주 {slots.length}회 · {formatMinutes(request.duration_minutes)} ·{" "}
                      {request.weeks}주 · {formatRelative(request.responded_at ?? request.created_at)}
                    </p>
                  </div>
                  <RequestStatusBadge status={request.status} />
                </CardBody>
              </Card>
            );
          })}
        </section>
      ) : null}

      <div>
        <LinkButton href="/teacher/schedule" variant="secondary" size="sm">
          내 일정 보기 →
        </LinkButton>
      </div>
    </div>
  );
}
