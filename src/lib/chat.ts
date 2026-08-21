"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Enums, Tables } from "@/lib/supabase/database.types";

export type ChatMessage = Tables<"lesson_messages"> & {
  /** Filled in lazily for attachments in the private bucket. */
  signedUrl?: string | null;
  /** Set while an optimistic message is still uploading. */
  pending?: boolean;
  failed?: boolean;
  progress?: number;
};

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

/**
 * Realtime carries messages within a second, but a lesson is live and a chat
 * that silently stops updating is worse than a slow one — so the table is also
 * swept, quickly while the websocket is down and slowly as a safety net.
 */
const POLL_WHEN_REALTIME_DOWN_MS = 2000;
const POLL_SAFETY_NET_MS = 12000;

export function kindForFile(file: File): Enums<"message_kind"> {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return "file";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reads an image's natural size so the bubble can reserve space before it loads. */
async function imageSize(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/**
 * Folds incoming rows into the list: replaces the optimistic copy of a message
 * the sender just wrote, drops duplicates, and keeps the list in send order.
 */
function merge(previous: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  let next = previous;
  for (const row of incoming) {
    next = next.filter(
      (m) =>
        m.id !== row.id &&
        !(m.pending && m.body === row.body && m.sender_id === row.sender_id),
    );
    next = [...next, row];
  }
  return next.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function useChat(lessonId: string, selfId: string) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<Tables<"message_reactions">[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const urlCache = useRef(new Map<string, string>());

  const signAttachment = useCallback(
    async (path: string): Promise<string | null> => {
      const cached = urlCache.current.get(path);
      if (cached) return cached;
      const { data } = await supabase.storage.from("lesson-media").createSignedUrl(path, 60 * 60);
      if (data?.signedUrl) {
        urlCache.current.set(path, data.signedUrl);
        return data.signedUrl;
      }
      return null;
    },
    [supabase],
  );

  const hydrate = useCallback(
    async (rows: ChatMessage[]): Promise<ChatMessage[]> =>
      Promise.all(
        rows.map(async (row) =>
          row.attachment_path
            ? { ...row, signedUrl: await signAttachment(row.attachment_path) }
            : row,
        ),
      ),
    [signAttachment],
  );

  // Initial load + realtime tail, with a polling sweep behind it.
  useEffect(() => {
    let active = true;
    let poll: ReturnType<typeof setInterval> | null = null;
    let newestSeen = "";

    async function load() {
      const [{ data: rows, error: loadError }, { data: reactionRows }] = await Promise.all([
        supabase
          .from("lesson_messages")
          .select("*")
          .eq("lesson_id", lessonId)
          .order("created_at", { ascending: true }),
        supabase
          .from("message_reactions")
          .select("*")
          .in(
            "message_id",
            (
              await supabase.from("lesson_messages").select("id").eq("lesson_id", lessonId)
            ).data?.map((m) => m.id) ?? [],
          ),
      ]);
      if (!active) return;
      if (loadError) {
        setError(loadError.message);
        setLoading(false);
        return;
      }
      const hydrated = await hydrate(rows ?? []);
      newestSeen = hydrated[hydrated.length - 1]?.created_at ?? newestSeen;
      setMessages(hydrated);
      setReactions(reactionRows ?? []);
      setLoading(false);
    }

    /** Picks up anything the websocket did not deliver. */
    async function sweep() {
      if (!active) return;
      const query = supabase
        .from("lesson_messages")
        .select("*")
        .eq("lesson_id", lessonId)
        .order("created_at", { ascending: true });
      const { data } = newestSeen ? await query.gt("created_at", newestSeen) : await query;
      if (!active || !data || data.length === 0) return;

      const hydrated = await hydrate(data);
      newestSeen = hydrated[hydrated.length - 1]?.created_at ?? newestSeen;
      setMessages((prev) => merge(prev, hydrated));
    }

    void load();

    const channel = supabase
      .channel(`chat:${lessonId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "lesson_messages", filter: `lesson_id=eq.${lessonId}` },
        async (payload) => {
          if (payload.eventType === "DELETE") {
            setMessages((prev) => prev.filter((m) => m.id !== (payload.old as { id: string }).id));
            return;
          }
          const row = payload.new as Tables<"lesson_messages">;
          const [hydrated] = await hydrate([row]);
          newestSeen = row.created_at > newestSeen ? row.created_at : newestSeen;
          setMessages((prev) => merge(prev, [hydrated!]));
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_reactions" },
        (payload) => {
          if (payload.eventType === "DELETE") {
            const old = payload.old as Tables<"message_reactions">;
            setReactions((prev) =>
              prev.filter(
                (r) =>
                  !(r.message_id === old.message_id && r.user_id === old.user_id && r.emoji === old.emoji),
              ),
            );
          } else {
            const row = payload.new as Tables<"message_reactions">;
            setReactions((prev) =>
              prev.some((r) => r.message_id === row.message_id && r.user_id === row.user_id && r.emoji === row.emoji)
                ? prev
                : [...prev, row],
            );
          }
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
  }, [lessonId, supabase, hydrate]);

  const sendText = useCallback(
    async (body: string, replyTo?: string | null) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const optimisticId = `pending-${crypto.randomUUID()}`;
      const optimistic: ChatMessage = {
        id: optimisticId,
        lesson_id: lessonId,
        sender_id: selfId,
        kind: "text",
        body: trimmed,
        attachment_path: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        attachment_width: null,
        attachment_height: null,
        duration_seconds: null,
        reply_to: replyTo ?? null,
        edited_at: null,
        deleted_at: null,
        created_at: new Date().toISOString(),
        pending: true,
      };
      setMessages((prev) => [...prev, optimistic]);

      const { error: insertError } = await supabase.from("lesson_messages").insert({
        lesson_id: lessonId,
        sender_id: selfId,
        kind: "text",
        body: trimmed,
        reply_to: replyTo ?? null,
      });

      if (insertError) {
        setMessages((prev) =>
          prev.map((m) => (m.id === optimisticId ? { ...m, pending: false, failed: true } : m)),
        );
        setError(insertError.message);
      }
    },
    [lessonId, selfId, supabase],
  );

  const sendFile = useCallback(
    async (file: File, replyTo?: string | null) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`파일이 너무 큽니다. 최대 ${formatBytes(MAX_ATTACHMENT_BYTES)}까지 보낼 수 있습니다.`);
        return;
      }
      const optimisticId = `pending-${crypto.randomUUID()}`;
      const kind = kindForFile(file);
      const localUrl = URL.createObjectURL(file);
      const size = await imageSize(file);

      setMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          lesson_id: lessonId,
          sender_id: selfId,
          kind,
          body: null,
          attachment_path: null,
          attachment_name: file.name,
          attachment_mime: file.type || "application/octet-stream",
          attachment_size: file.size,
          attachment_width: size?.width ?? null,
          attachment_height: size?.height ?? null,
          duration_seconds: null,
          reply_to: replyTo ?? null,
          edited_at: null,
          deleted_at: null,
          created_at: new Date().toISOString(),
          signedUrl: localUrl,
          pending: true,
        },
      ]);

      // Path must start with the lesson id: the storage policy reads it to
      // decide who may download the object.
      const safeName = file.name.replace(/[^\w.\-가-힣]/g, "_").slice(-80);
      const path = `${lessonId}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("lesson-media")
        .upload(path, file, { contentType: file.type || undefined, upsert: false });

      if (uploadError) {
        setMessages((prev) =>
          prev.map((m) => (m.id === optimisticId ? { ...m, pending: false, failed: true } : m)),
        );
        setError(`업로드 실패: ${uploadError.message}`);
        return;
      }

      const { error: insertError } = await supabase.from("lesson_messages").insert({
        lesson_id: lessonId,
        sender_id: selfId,
        kind,
        attachment_path: path,
        attachment_name: file.name,
        attachment_mime: file.type || "application/octet-stream",
        attachment_size: file.size,
        attachment_width: size?.width ?? null,
        attachment_height: size?.height ?? null,
        reply_to: replyTo ?? null,
      });

      if (insertError) {
        // Do not leave an orphan object behind in the bucket.
        await supabase.storage.from("lesson-media").remove([path]);
        setMessages((prev) =>
          prev.map((m) => (m.id === optimisticId ? { ...m, pending: false, failed: true } : m)),
        );
        setError(insertError.message);
      }
    },
    [lessonId, selfId, supabase],
  );

  const toggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      const mine = reactions.find(
        (r) => r.message_id === messageId && r.user_id === selfId && r.emoji === emoji,
      );
      if (mine) {
        await supabase
          .from("message_reactions")
          .delete()
          .eq("message_id", messageId)
          .eq("user_id", selfId)
          .eq("emoji", emoji);
      } else {
        await supabase
          .from("message_reactions")
          .insert({ message_id: messageId, user_id: selfId, emoji });
      }
    },
    [reactions, selfId, supabase],
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      await supabase
        .from("lesson_messages")
        .update({ deleted_at: new Date().toISOString(), body: null })
        .eq("id", messageId);
    },
    [supabase],
  );

  /** Marks everything the other side sent as read. */
  const markRead = useCallback(async () => {
    const unread = messages.filter((m) => m.sender_id && m.sender_id !== selfId && !m.pending);
    if (unread.length === 0) return;
    await supabase
      .from("message_receipts")
      .upsert(unread.map((m) => ({ message_id: m.id, user_id: selfId })), {
        onConflict: "message_id,user_id",
      });
  }, [messages, selfId, supabase]);

  return {
    messages,
    reactions,
    loading,
    error,
    clearError: () => setError(null),
    sendText,
    sendFile,
    toggleReaction,
    deleteMessage,
    markRead,
  };
}
