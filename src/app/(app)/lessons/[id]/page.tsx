import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Stat } from "@/components/ui";
import { LessonStatusBadge } from "@/components/lessons/StatusBadge";
import { SummaryForm } from "@/components/lessons/SummaryForm";
import { ReviewForm } from "@/components/lessons/ReviewForm";
import { LessonTranscript } from "@/components/lessons/LessonTranscript";
import { formatMinutes, rubricAverage } from "@/lib/domain";
import { formatWeekdayTime } from "@/lib/time";

export const metadata: Metadata = { title: "수업 복습" };
export const dynamic = "force-dynamic";

const RUBRIC_LABELS = {
  pronunciation: "발음",
  fluency: "유창성",
  grammar: "문법",
  vocabulary: "어휘",
} as const;

function stamp(seconds: number | null): string {
  if (seconds === null) return "";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default async function LessonDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireViewer();
  const supabase = await createClient();
  const zone = viewer.profile.timezone;

  const { data: lesson } = await supabase.from("lessons").select("*").eq("id", id).maybeSingle();
  if (!lesson) notFound();

  const isTeacher = lesson.teacher_id === viewer.id;
  const isStudent = lesson.student_id === viewer.id;
  if (!isTeacher && !isStudent && viewer.profile.role !== "master") redirect("/dashboard");

  const counterpartId = isTeacher ? lesson.student_id : lesson.teacher_id;

  const [{ data: counterpart }, { data: feedback }, { data: review }] = await Promise.all([
    supabase.from("profiles").select("full_name, avatar_url").eq("id", counterpartId).maybeSingle(),
    supabase
      .from("lesson_feedback")
      .select("*")
      .eq("lesson_id", id)
      .order("created_at", { ascending: true }),
    supabase.from("lesson_reviews").select("*").eq("lesson_id", id).maybeSingle(),
  ]);

  const live = (feedback ?? []).filter((f) => f.kind === "live");
  const summary = (feedback ?? []).find((f) => f.kind === "summary") ?? null;
  const average = summary
    ? rubricAverage({
        pronunciation: summary.pronunciation ?? undefined,
        fluency: summary.fluency ?? undefined,
        grammar: summary.grammar ?? undefined,
        vocabulary: summary.vocabulary ?? undefined,
      })
    : null;

  return (
    <div className="space-y-6">
      <Link href={isTeacher ? "/teacher/schedule" : "/lessons?tab=past"} className="text-sm text-muted hover:underline">
        ← 목록으로
      </Link>

      <Card>
        <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={counterpart?.full_name ?? "상대방"} src={counterpart?.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold">
                {counterpart?.full_name ?? "상대방"}
                {isStudent ? " 선생님" : " 학생"}
              </h1>
              <LessonStatusBadge status={lesson.status} />
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {formatWeekdayTime(lesson.starts_at, zone)} · 예정 {formatMinutes(lesson.duration_minutes)}
              {lesson.actual_minutes ? ` · 실제 ${formatMinutes(lesson.actual_minutes)}` : ""}
            </p>
            {lesson.topic ? <p className="mt-1 text-sm">주제: {lesson.topic}</p> : null}
            {lesson.cancel_reason ? (
              <p className="mt-1 text-sm text-muted">취소 사유: {lesson.cancel_reason}</p>
            ) : null}
            {lesson.refunded_minutes > 0 ? (
              <p className="mt-1 text-sm text-muted">
                환불된 수업시간 {formatMinutes(lesson.refunded_minutes)}
              </p>
            ) : null}
          </div>
        </CardBody>
      </Card>

      {summary && average !== null ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="종합" value={average.toFixed(1)} sub="5점 만점" />
          {(Object.keys(RUBRIC_LABELS) as (keyof typeof RUBRIC_LABELS)[]).map((key) => (
            <Stat key={key} label={RUBRIC_LABELS[key]} value={summary[key] ?? "–"} />
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="수업 중 받은 교정"
              description={`${live.length}건`}
            />
            <CardBody className="space-y-3">
              {live.length === 0 ? (
                <p className="text-sm text-muted">기록된 교정이 없습니다.</p>
              ) : (
                live.map((f) => (
                  <div key={f.id} className="rounded-xl border border-app p-3">
                    <span className="rounded bg-brand-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand-800 dark:bg-brand-900 dark:text-brand-100">
                      {stamp(f.offset_seconds)}
                    </span>
                    {f.quoted_text ? (
                      <p className="mt-1.5 text-sm text-muted line-through">{f.quoted_text}</p>
                    ) : null}
                    {f.corrected_text ? (
                      <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">
                        → {f.corrected_text}
                      </p>
                    ) : null}
                    <p className="mt-1 whitespace-pre-wrap text-sm">{f.body}</p>
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="수업 총평" />
            <CardBody>
              {isTeacher ? (
                <SummaryForm
                  lessonId={id}
                  initial={
                    summary
                      ? {
                          body: summary.body,
                          pronunciation: summary.pronunciation ?? undefined,
                          fluency: summary.fluency ?? undefined,
                          grammar: summary.grammar ?? undefined,
                          vocabulary: summary.vocabulary ?? undefined,
                          homework: summary.homework ?? undefined,
                          newVocabulary: summary.new_vocabulary,
                        }
                      : null
                  }
                />
              ) : summary ? (
                <div className="space-y-4">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{summary.body}</p>
                  {summary.homework ? (
                    <div>
                      <p className="text-sm font-semibold">숙제</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{summary.homework}</p>
                    </div>
                  ) : null}
                  {summary.new_vocabulary.length > 0 ? (
                    <div>
                      <p className="text-sm font-semibold">오늘의 단어</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {summary.new_vocabulary.map((word) => (
                          <Badge key={word} tone="brand">
                            {word}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  title="아직 총평이 없습니다"
                  description="선생님이 총평을 남기면 여기에 표시됩니다."
                />
              )}
            </CardBody>
          </Card>

          {isStudent && lesson.status === "completed" ? (
            <Card>
              <CardHeader title="이 수업 후기" />
              <CardBody>
                <ReviewForm
                  lessonId={id}
                  teacherId={lesson.teacher_id}
                  initialRating={review?.rating}
                  initialComment={review?.comment}
                />
              </CardBody>
            </Card>
          ) : null}
        </div>

        <Card className="flex max-h-[70vh] flex-col overflow-hidden">
          <CardHeader title="수업 중 주고받은 자료" description="채팅과 첨부파일이 그대로 남아 있습니다." />
          <LessonTranscript
            lessonId={id}
            selfId={viewer.id}
            counterpartName={counterpart?.full_name ?? "상대방"}
            timezone={zone}
          />
        </Card>
      </div>
    </div>
  );
}
