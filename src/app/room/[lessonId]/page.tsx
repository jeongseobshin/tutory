import { notFound, redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canJoinRoom, roomState } from "@/lib/domain";
import { Classroom } from "@/components/room/Classroom";
import { Card, CardBody, LinkButton } from "@/components/ui";
import { formatWeekdayTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  const viewer = await requireViewer();
  const supabase = await createClient();

  const { data: lesson } = await supabase
    .from("lessons")
    .select("*")
    .eq("id", lessonId)
    .maybeSingle();

  if (!lesson) notFound();

  const isTeacher = lesson.teacher_id === viewer.id;
  const isStudent = lesson.student_id === viewer.id;
  if (!isTeacher && !isStudent) redirect("/dashboard");

  const peerId = isTeacher ? lesson.student_id : lesson.teacher_id;
  const { data: peer } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url")
    .eq("id", peerId)
    .maybeSingle();

  const timing = { startsAt: new Date(lesson.starts_at), durationMinutes: lesson.duration_minutes };
  const now = new Date();

  if (!canJoinRoom(timing, lesson.status, now)) {
    const state = roomState(timing, now);
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center px-4">
        <Card className="w-full">
          <CardBody className="space-y-4 text-center">
            <p className="text-4xl" aria-hidden>
              {state.phase === "too_early" ? "⏳" : "🔒"}
            </p>
            <div>
              <h1 className="text-lg font-semibold">
                {state.phase === "too_early"
                  ? "아직 입장할 수 없습니다"
                  : lesson.status === "completed"
                    ? "이미 종료된 수업입니다"
                    : lesson.status.startsWith("canceled")
                      ? "취소된 수업입니다"
                      : "입장 가능 시간이 지났습니다"}
              </h1>
              <p className="mt-2 text-sm text-muted">
                {state.phase === "too_early"
                  ? `수업 시작 10분 전인 ${formatWeekdayTime(state.opensAt, viewer.profile.timezone)}부터 입장할 수 있습니다.`
                  : "수업 기록과 피드백은 수업 내역에서 확인할 수 있습니다."}
              </p>
            </div>
            <div className="flex justify-center gap-2">
              <LinkButton variant="secondary" href={isTeacher ? "/teacher/schedule" : "/lessons"}>
                일정으로
              </LinkButton>
              {lesson.status === "completed" ? (
                <LinkButton href={`/lessons/${lesson.id}`}>복습하기</LinkButton>
              ) : null}
            </div>
          </CardBody>
        </Card>
      </main>
    );
  }

  return (
    <Classroom
      lessonId={lesson.id}
      self={{
        id: viewer.id,
        name: viewer.profile.full_name,
        avatar: viewer.profile.avatar_url,
        isTeacher,
      }}
      peer={{
        id: peerId,
        name: peer?.full_name ?? "상대방",
        avatar: peer?.avatar_url ?? null,
      }}
      timezone={viewer.profile.timezone}
      startsAtIso={lesson.starts_at}
      durationMinutes={lesson.duration_minutes}
      started={lesson.status === "live"}
    />
  );
}
