"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Avatar, Spinner } from "@/components/ui";
import { formatBytes, useChat, type ChatMessage } from "@/lib/chat";
import { formatTime } from "@/lib/time";

const QUICK_REACTIONS = ["👍", "❤️", "😄", "🎉", "🤔"];

interface Participant {
  id: string;
  name: string;
  avatar: string | null;
}

function Attachment({ message }: { message: ChatMessage }) {
  const url = message.signedUrl;

  if (message.kind === "image") {
    const ratio =
      message.attachment_width && message.attachment_height
        ? message.attachment_width / message.attachment_height
        : 4 / 3;
    return (
      <a href={url ?? undefined} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url ?? ""}
          alt={message.attachment_name ?? "이미지"}
          style={{ aspectRatio: ratio }}
          className="max-h-64 w-full max-w-[260px] rounded-xl object-cover"
        />
      </a>
    );
  }

  if (message.kind === "video") {
    return (
      <video src={url ?? undefined} controls className="max-h-64 w-full max-w-[260px] rounded-xl" />
    );
  }

  if (message.kind === "audio") {
    return <audio src={url ?? undefined} controls className="w-[240px]" />;
  }

  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noreferrer"
      download={message.attachment_name ?? undefined}
      className="flex items-center gap-3 rounded-xl border border-app px-3 py-2.5 hover:surface-muted"
    >
      <span className="text-xl" aria-hidden>
        📎
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{message.attachment_name}</span>
        <span className="block text-xs text-muted">
          {message.attachment_size ? formatBytes(message.attachment_size) : ""}
        </span>
      </span>
    </a>
  );
}

export function ChatPanel({
  lessonId,
  self,
  peer,
  timezone,
  className,
}: {
  lessonId: string;
  self: Participant;
  peer: Participant;
  timezone: string;
  className?: string;
}) {
  const chat = useChat(lessonId, self.id);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [dragging, setDragging] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  // Only auto-scroll when the reader is already at the bottom, so reading back
  // through history is not yanked away by an incoming message.
  useEffect(() => {
    if (stickToBottom.current) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat.messages]);

  useEffect(() => {
    void chat.markRead();
  }, [chat]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function submit() {
    const body = draft;
    setDraft("");
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    await chat.sendText(body, reply);
  }

  async function handleFiles(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      await chat.sendFile(file, replyTo?.id ?? null);
    }
    setReplyTo(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  const nameFor = (senderId: string | null) =>
    senderId === self.id ? self.name : senderId === peer.id ? peer.name : "시스템";

  return (
    <div
      className={cn("flex min-h-0 flex-col", className)}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      <div
        ref={listRef}
        onScroll={onScroll}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {chat.loading ? (
          <div className="flex justify-center py-8 text-muted">
            <Spinner />
          </div>
        ) : chat.messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            수업 중 자료나 메모를 자유롭게 주고받아 보세요.
          </p>
        ) : null}

        {chat.messages.map((message, index) => {
          if (message.kind === "system") {
            return (
              <p key={message.id} className="py-1 text-center text-xs text-muted">
                {message.body}
              </p>
            );
          }

          const mine = message.sender_id === self.id;
          const prev = chat.messages[index - 1];
          const grouped =
            prev &&
            prev.sender_id === message.sender_id &&
            prev.kind !== "system" &&
            new Date(message.created_at).getTime() - new Date(prev.created_at).getTime() < 120_000;

          const parent = message.reply_to
            ? chat.messages.find((m) => m.id === message.reply_to)
            : null;
          const mine_reactions = chat.reactions.filter((r) => r.message_id === message.id);
          const grouped_reactions = Object.entries(
            mine_reactions.reduce<Record<string, number>>((acc, r) => {
              acc[r.emoji] = (acc[r.emoji] ?? 0) + 1;
              return acc;
            }, {}),
          );

          return (
            <div
              key={message.id}
              className={cn("group flex items-end gap-2", mine ? "flex-row-reverse" : "flex-row")}
            >
              <span className={cn("w-8 shrink-0", grouped && "invisible")}>
                {!mine ? <Avatar name={nameFor(message.sender_id)} src={peer.avatar} size="sm" /> : null}
              </span>

              <div className={cn("flex max-w-[78%] flex-col gap-1", mine ? "items-end" : "items-start")}>
                {!grouped && !mine ? (
                  <span className="px-1 text-xs font-medium text-muted">
                    {nameFor(message.sender_id)}
                  </span>
                ) : null}

                {parent ? (
                  <span
                    className={cn(
                      "max-w-full truncate rounded-lg border-l-2 border-brand-400 px-2 py-1 text-xs text-muted",
                      "surface-muted",
                    )}
                  >
                    ↩ {parent.body ?? parent.attachment_name ?? "첨부파일"}
                  </span>
                ) : null}

                <div
                  className={cn(
                    "relative rounded-2xl px-3.5 py-2.5 text-sm",
                    message.kind === "text"
                      ? mine
                        ? "bg-brand-600 text-white"
                        : "surface-muted"
                      : "surface-muted p-1.5",
                    message.pending && "opacity-60",
                    message.failed && "ring-1 ring-red-500",
                  )}
                >
                  {message.deleted_at ? (
                    <span className="italic text-muted">삭제된 메시지입니다</span>
                  ) : message.kind === "text" ? (
                    <span className="whitespace-pre-wrap break-words">{message.body}</span>
                  ) : (
                    <Attachment message={message} />
                  )}
                </div>

                {grouped_reactions.length > 0 ? (
                  <div className="flex gap-1">
                    {grouped_reactions.map(([emoji, count]) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void chat.toggleReaction(message.id, emoji)}
                        className="surface rounded-full border border-app px-1.5 py-0.5 text-xs"
                      >
                        {emoji} {count > 1 ? count : ""}
                      </button>
                    ))}
                  </div>
                ) : null}

                <span className="px-1 text-[10px] text-muted">
                  {message.pending
                    ? "전송 중…"
                    : message.failed
                      ? "전송 실패"
                      : formatTime(message.created_at, timezone)}
                </span>
              </div>

              {/* Hover actions */}
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  onClick={() => setReplyTo(message)}
                  aria-label="답장"
                  className="rounded p-1 text-xs hover:surface-muted"
                >
                  ↩
                </button>
                {QUICK_REACTIONS.slice(0, 2).map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void chat.toggleReaction(message.id, emoji)}
                    aria-label={`${emoji} 반응`}
                    className="rounded p-1 text-xs hover:surface-muted"
                  >
                    {emoji}
                  </button>
                ))}
                {mine && !message.deleted_at ? (
                  <button
                    type="button"
                    onClick={() => void chat.deleteMessage(message.id)}
                    aria-label="삭제"
                    className="rounded p-1 text-xs hover:surface-muted"
                  >
                    🗑
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {chat.error ? (
        <button
          type="button"
          onClick={chat.clearError}
          className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-2 text-left text-xs text-red-700 dark:bg-red-950/60 dark:text-red-200"
        >
          {chat.error} (탭하여 닫기)
        </button>
      ) : null}

      {replyTo ? (
        <div className="mx-4 mb-2 flex items-center gap-2 rounded-lg border-l-2 border-brand-500 surface-muted px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 truncate">
            ↩ {replyTo.body ?? replyTo.attachment_name ?? "첨부파일"}
          </span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="답장 취소">
            ✕
          </button>
        </div>
      ) : null}

      <div className={cn("border-t border-app p-3", dragging && "bg-brand-50 dark:bg-brand-950/40")}>
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="파일 첨부"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:surface-muted"
          >
            📎
          </button>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={1}
            placeholder="메시지를 입력하세요 (Shift+Enter 줄바꿈)"
            className="max-h-32 min-h-10 flex-1 resize-none rounded-2xl border border-app surface px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!draft.trim()}
            aria-label="보내기"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white disabled:opacity-40"
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
