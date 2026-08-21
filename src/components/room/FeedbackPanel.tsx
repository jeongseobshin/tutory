"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/lib/supabase/database.types";
import { addLiveFeedbackAction } from "@/app/actions/feedback";
import { Button, Input, Spinner, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

/** Same reasoning as the chat: a live lesson must not depend on a websocket. */
const POLL_WHEN_REALTIME_DOWN_MS = 2000;
const POLL_SAFETY_NET_MS = 12000;

function stamp(seconds: number | null): string {
  if (seconds === null) return "";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * The teacher's side is a compose box; the student's side is a read-only feed
 * that fills in live over Realtime, so corrections land while they are still
 * fresh in the conversation.
 */
export function FeedbackPanel({
  lessonId,
  isTeacher,
  elapsedSeconds,
  className,
}: {
  lessonId: string;
  isTeacher: boolean;
  elapsedSeconds: number;
  className?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Tables<"lesson_feedback">[]>([]);
  const [loading, setLoading] = useState(true);
  const [quoted, setQuoted] = useState("");
  const [corrected, setCorrected] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    let poll: ReturnType<typeof setInterval> | null = null;

    async function sweep(initial = false) {
      const { data } = await supabase
        .from("lesson_feedback")
        .select("*")
        .eq("lesson_id", lessonId)
        .order("created_at", { ascending: true });
      if (!active) return;
      setItems(data ?? []);
      if (initial) setLoading(false);
    }

    void sweep(true);

    const channel = supabase
      .channel(`feedback:${lessonId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "lesson_feedback", filter: `lesson_id=eq.${lessonId}` },
        (payload) => {
          if (payload.eventType === "DELETE") {
            setItems((prev) => prev.filter((f) => f.id !== (payload.old as { id: string }).id));
            return;
          }
          const row = payload.new as Tables<"lesson_feedback">;
          setItems((prev) => [...prev.filter((f) => f.id !== row.id), row]);
        },
      )
      .subscribe((status) => {
        const live = status === "SUBSCRIBED";
        if (poll) clearInterval(poll);
        poll = setInterval(
          () => void sweep(),
          live ? POLL_SAFETY_NET_MS : POLL_WHEN_REALTIME_DOWN_MS,
        );
      });

    return () => {
      active = false;
      if (poll) clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [lessonId, supabase]);

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await addLiveFeedbackAction({
        lessonId,
        body: note,
        offsetSeconds: elapsedSeconds,
        quotedText: quoted || undefined,
        correctedText: corrected || undefined,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setNote("");
      setQuoted("");
      setCorrected("");
    });
  }

  const live = items.filter((f) => f.kind === "live");

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex justify-center py-8 text-muted">
            <Spinner />
          </div>
        ) : live.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            {isTeacher
              ? "수업 중 교정할 표현이 나오면 바로 기록해 주세요. 학생 화면에 즉시 표시됩니다."
              : "선생님이 남긴 교정이 여기에 실시간으로 표시됩니다."}
          </p>
        ) : null}

        {live.map((f) => (
          <div key={f.id} className="rounded-xl border border-app surface p-3">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="rounded bg-brand-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand-800 dark:bg-brand-900 dark:text-brand-100">
                {stamp(f.offset_seconds)}
              </span>
            </div>
            {f.quoted_text ? (
              <p className="text-sm text-muted line-through">{f.quoted_text}</p>
            ) : null}
            {f.corrected_text ? (
              <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">
                → {f.corrected_text}
              </p>
            ) : null}
            <p className="mt-1 whitespace-pre-wrap text-sm">{f.body}</p>
          </div>
        ))}
      </div>

      {isTeacher ? (
        <div className="space-y-2 border-t border-app p-3">
          {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={quoted}
              onChange={(e) => setQuoted(e.target.value)}
              placeholder="학생이 말한 표현"
              className="text-xs"
            />
            <Input
              value={corrected}
              onChange={(e) => setCorrected(e.target.value)}
              placeholder="올바른 표현"
              className="text-xs"
            />
          </div>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="설명을 적어 주세요"
            className="text-sm"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") submit();
            }}
          />
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted">{stamp(elapsedSeconds)} 시점에 기록</span>
            <Button size="sm" onClick={submit} disabled={pending || !note.trim()}>
              {pending ? "저장 중…" : "피드백 남기기"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
