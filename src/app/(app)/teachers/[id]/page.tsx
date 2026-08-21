import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, LinkButton } from "@/components/ui";
import { BookingForm } from "@/components/booking/BookingForm";
import { StartLessonButton } from "@/components/booking/StartLessonButton";
import { FollowButton } from "@/components/booking/FollowButton";
import { EMPTY_WALLET, formatMinutes, type AvailabilityWindow, type BusyInterval } from "@/lib/domain";
import { WEEKDAY_LABELS_KO, formatWeekdayTime, minuteLabel, utcSlotToLocal } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("full_name").eq("id", id).maybeSingle();
  return { title: data?.full_name ? `${data.full_name} 선생님` : "선생님" };
}

export default async function TeacherProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireRole("student", "master");
  const supabase = await createClient();

  const [{ data: teacher }, { data: profile }] = await Promise.all([
    supabase.from("teacher_profiles").select("*").eq("id", id).maybeSingle(),
    supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
  ]);
  if (!teacher || !profile) notFound();

  const nowIso = new Date().toISOString();
  const horizonIso = new Date(Date.now() + 120 * 86_400_000).toISOString();

  const [
    { data: availabilityRows },
    { data: reviews },
    { data: wallet },
    { data: myLessons },
    { data: teacherLessons },
    { data: follow },
    { data: pendingRequests },
    { data: pastLessons },
  ] = await Promise.all([
    supabase.from("teacher_availability").select("*").eq("teacher_id", id),
    supabase
      .from("lesson_reviews")
      .select("*, profiles!lesson_reviews_student_id_fkey(full_name, avatar_url)")
      .eq("teacher_id", id)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase.from("wallets").select("*").eq("student_id", viewer.id).maybeSingle(),
    supabase
      .from("lessons")
      .select("*")
      .eq("student_id", viewer.id)
      .in("status", ["scheduled", "live"])
      .lte("starts_at", horizonIso)
      .order("starts_at", { ascending: true }),
    supabase
      .from("lessons")
      .select("starts_at, duration_minutes")
      .eq("teacher_id", id)
      .in("status", ["scheduled", "live"])
      .gte("starts_at", nowIso)
      .lte("starts_at", horizonIso),
    supabase
      .from("student_teachers")
      .select("teacher_id")
      .eq("student_id", viewer.id)
      .eq("teacher_id", id)
      .maybeSingle(),
    supabase
      .from("booking_requests")
      .select("*")
      .eq("student_id", viewer.id)
      .eq("teacher_id", id)
      .in("status", ["pending", "countered"]),
    supabase
      .from("lessons")
      .select("id, starts_at, duration_minutes, status")
      .eq("student_id", viewer.id)
      .eq("teacher_id", id)
      .eq("status", "completed")
      .order("starts_at", { ascending: false })
      .limit(5),
  ]);

  const availability: AvailabilityWindow[] = (availabilityRows ?? []).map((row) => ({
    weekday: row.weekday,
    startMinute: row.start_minute,
    endMinute: row.end_minute,
  }));

  const studentBusy: BusyInterval[] = (myLessons ?? []).map((l) => ({
    startsAt: new Date(l.starts_at),
    durationMinutes: l.duration_minutes,
  }));
  const teacherBusy: BusyInterval[] = (teacherLessons ?? []).map((l) => ({
    startsAt: new Date(l.starts_at),
    durationMinutes: l.duration_minutes,
  }));

  // The next lesson with *this* teacher drives the 수업 시작 button.
  const nextWithTeacher = (myLessons ?? []).find(
    (l) => l.teacher_id === id && new Date(l.starts_at).getTime() + l.duration_minutes * 60_000 + 15 * 60_000 > Date.now(),
  );

  const zone = viewer.profile.timezone;

  return (
    <div className="space-y-6">
      <Link href="/teachers" className="text-sm text-muted hover:underline">
        ← 선생님 목록
      </Link>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardBody className="flex flex-col gap-4 sm:flex-row">
              <Avatar name={profile.full_name} src={profile.avatar_url} size="xl" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h1 className="text-2xl font-bold">{profile.full_name}</h1>
                    <p className="text-muted">{teacher.headline || "영어 튜터"}</p>
                  </div>
                  <FollowButton teacherId={id} following={Boolean(follow)} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  {teacher.rating_count > 0 ? (
                    <span className="font-semibold">
                      ⭐ {Number(teacher.rating_avg).toFixed(1)}
                      <span className="ml-1 font-normal text-muted">
                        후기 {teacher.rating_count}개
                      </span>
                    </span>
                  ) : (
                    <span className="text-muted">아직 후기가 없습니다</span>
                  )}
                  <span className="text-muted">수업 {teacher.lessons_taught}회</span>
                  <span className="text-muted">경력 {teacher.years_experience}년</span>
                  <span className="text-muted">모국어 {teacher.native_language}</span>
                </div>

                {teacher.specialties.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {teacher.specialties.map((s) => (
                      <Badge key={s} tone="brand">
                        {s}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </CardBody>
          </Card>

          {teacher.intro ? (
            <Card>
              <CardHeader title="선생님 소개" />
              <CardBody>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{teacher.intro}</p>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="수업 가능 시간"
              description={`${zone} 기준으로 표시됩니다.`}
            />
            <CardBody>
              {availability.length === 0 ? (
                <p className="text-sm text-muted">아직 등록된 수업 가능 시간이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(
                    availability.reduce<Record<number, string[]>>((acc, w) => {
                      const from = utcSlotToLocal(w.weekday, w.startMinute, zone);
                      const to = utcSlotToLocal(w.weekday, w.endMinute % 1440, zone);
                      (acc[from.weekday] ??= []).push(
                        `${minuteLabel(from.minute)} – ${minuteLabel(to.minute)}`,
                      );
                      return acc;
                    }, {}),
                  )
                    .sort(([a], [b]) => Number(a) - Number(b))
                    .map(([weekday, ranges]) => (
                      <div key={weekday} className="flex gap-3 text-sm">
                        <span className="w-8 font-bold text-muted">
                          {WEEKDAY_LABELS_KO[Number(weekday)]}
                        </span>
                        <span className="font-mono">{ranges.join(", ")}</span>
                      </div>
                    ))}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`후기 ${teacher.rating_count}개`} />
            <CardBody className="space-y-4">
              {(reviews ?? []).length === 0 ? (
                <p className="text-sm text-muted">아직 후기가 없습니다.</p>
              ) : (
                (reviews ?? []).map((review) => {
                  const student = review.profiles as unknown as {
                    full_name: string;
                    avatar_url: string | null;
                  } | null;
                  return (
                    <div key={review.lesson_id} className="flex gap-3">
                      <Avatar name={student?.full_name ?? "학생"} src={student?.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {student?.full_name ?? "학생"}{" "}
                          <span className="ml-1 font-normal">{"⭐".repeat(review.rating)}</span>
                        </p>
                        {review.comment ? (
                          <p className="mt-0.5 text-sm text-muted">{review.comment}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </CardBody>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          {nextWithTeacher ? (
            <Card>
              <CardHeader
                title="다음 수업"
                description={`${formatWeekdayTime(nextWithTeacher.starts_at, zone)} · ${formatMinutes(nextWithTeacher.duration_minutes)}`}
              />
              <CardBody>
                <StartLessonButton
                  lessonId={nextWithTeacher.id}
                  startsAtIso={nextWithTeacher.starts_at}
                  durationMinutes={nextWithTeacher.duration_minutes}
                  status={nextWithTeacher.status}
                  timezone={zone}
                />
              </CardBody>
            </Card>
          ) : null}

          {(pendingRequests ?? []).length > 0 ? (
            <Card>
              <CardBody className="space-y-2">
                <p className="text-sm font-semibold">응답을 기다리는 신청이 있습니다</p>
                <p className="text-sm text-muted">
                  {formatMinutes((pendingRequests ?? []).reduce((s, r) => s + r.total_minutes, 0))}이
                  예약되어 있습니다.
                </p>
                <LinkButton href="/lessons?tab=requests" variant="secondary" size="sm">
                  신청 내역 보기
                </LinkButton>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="수업 신청하기" />
            <CardBody>
              <BookingForm
                teacherId={id}
                teacherName={profile.full_name}
                availability={availability}
                timezone={zone}
                wallet={
                  wallet
                    ? {
                        balanceMinutes: wallet.balance_minutes,
                        reservedMinutes: wallet.reserved_minutes,
                      }
                    : EMPTY_WALLET
                }
                teacherBusy={teacherBusy}
                studentBusy={studentBusy}
              />
            </CardBody>
          </Card>

          {(pastLessons ?? []).length > 0 ? (
            <Card>
              <CardHeader title="이 선생님과의 지난 수업" />
              <CardBody className="space-y-2">
                {(pastLessons ?? []).map((lesson) => (
                  <Link
                    key={lesson.id}
                    href={`/lessons/${lesson.id}`}
                    className="flex items-center justify-between rounded-lg px-2 py-2 text-sm hover:surface-muted"
                  >
                    <span>{formatWeekdayTime(lesson.starts_at, zone)}</span>
                    <span className="text-muted">복습 →</span>
                  </Link>
                ))}
              </CardBody>
            </Card>
          ) : (
            <Card>
              <EmptyState title="아직 이 선생님과의 수업이 없습니다" />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
