"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/lib/supabase/database.types";
import { formatBytes } from "@/lib/chat";
import { formatTime } from "@/lib/time";
import { Spinner } from "@/components/ui";
import { cn } from "@/lib/cn";

type Row = Tables<"lesson_messages"> & { url?: string | null };

/**
 * Read-only replay of a finished lesson's chat. Attachments live in a private
 * bucket, so each one needs a short-lived signed URL.
 */
export function LessonTranscript({
  lessonId,
  selfId,
  counterpartName,
  timezone,
}: {
  lessonId: string;
  selfId: string;
  counterpartName: string;
  timezone: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data } = await supabase
        .from("lesson_messages")
        .select("*")
        .eq("lesson_id", lessonId)
        .order("created_at", { ascending: true });

      const withUrls = await Promise.all(
        (data ?? []).map(async (row) => {
          if (!row.attachment_path) return row;
          const { data: signed } = await supabase.storage
            .from("lesson-media")
            .createSignedUrl(row.attachment_path, 60 * 60);
          return { ...row, url: signed?.signedUrl ?? null };
        }),
      );
      if (!active) return;
      setRows(withUrls);
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [lessonId, supabase]);

  if (loading) {
    return (
      <div className="flex justify-center py-10 text-muted">
        <Spinner />
      </div>
    );
  }

  if (rows.filter((r) => r.kind !== "system").length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-muted">주고받은 메시지가 없습니다.</p>;
  }

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
      {rows.map((row) => {
        if (row.kind === "system") {
          return (
            <p key={row.id} className="text-center text-xs text-muted">
              {row.body}
            </p>
          );
        }
        const mine = row.sender_id === selfId;
        return (
          <div key={row.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
            <span className="px-1 text-xs text-muted">
              {mine ? "나" : counterpartName} · {formatTime(row.created_at, timezone)}
            </span>
            <div
              className={cn(
                "mt-0.5 max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm",
                mine ? "bg-brand-600 text-white" : "surface-muted",
              )}
            >
              {row.deleted_at ? (
                <span className="italic opacity-70">삭제된 메시지</span>
              ) : row.kind === "text" ? (
                <span className="whitespace-pre-wrap break-words">{row.body}</span>
              ) : row.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.url ?? ""} alt={row.attachment_name ?? ""} className="max-h-56 rounded-lg" />
              ) : row.kind === "video" ? (
                <video src={row.url ?? undefined} controls className="max-h-56 rounded-lg" />
              ) : row.kind === "audio" ? (
                <audio src={row.url ?? undefined} controls />
              ) : (
                <a
                  href={row.url ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                  download={row.attachment_name ?? undefined}
                  className="flex items-center gap-2 underline"
                >
                  📎 {row.attachment_name}
                  {row.attachment_size ? (
                    <span className="opacity-70">({formatBytes(row.attachment_size)})</span>
                  ) : null}
                </a>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
