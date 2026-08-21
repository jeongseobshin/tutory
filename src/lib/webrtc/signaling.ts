"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

export type SignalKind = "offer" | "answer" | "ice" | "bye" | "renegotiate";

export interface Signal {
  id: number;
  kind: SignalKind;
  payload: unknown;
}

/**
 * Offer/answer/ICE relay over the `webrtc_signals` table.
 *
 * A table rather than a broadcast channel because RLS already guarantees that
 * only the two participants of a lesson can read or write a row addressed to
 * them; the rows are deleted as they are consumed and swept by a cron job.
 */
export class SignalingChannel {
  private readonly supabase = createClient();
  private channel: RealtimeChannel | null = null;
  private closed = false;

  constructor(
    private readonly lessonId: string,
    private readonly selfId: string,
    private readonly peerId: string,
  ) {}

  /**
   * Subscribes, then drains anything the peer sent before we were listening.
   * `onSignal` may be called re-entrantly, so it must tolerate ordering.
   */
  async connect(onSignal: (signal: Signal) => void | Promise<void>): Promise<void> {
    this.channel = this.supabase
      .channel(`signals:${this.lessonId}:${this.selfId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "webrtc_signals",
          filter: `recipient_id=eq.${this.selfId}`,
        },
        (payload) => {
          const row = payload.new as { id: number; lesson_id: string; kind: SignalKind; payload: unknown };
          if (row.lesson_id !== this.lessonId) return;
          void this.consume({ id: row.id, kind: row.kind, payload: row.payload }, onSignal);
        },
      );

    await new Promise<void>((resolve, reject) => {
      this.channel!.subscribe((status, err) => {
        if (status === "SUBSCRIBED") resolve();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          reject(err ?? new Error(`시그널링 채널 연결 실패 (${status})`));
        }
      });
    });

    await this.drain(onSignal);
  }

  /** Signals that arrived before the subscription was live. */
  private async drain(onSignal: (signal: Signal) => void | Promise<void>): Promise<void> {
    const { data } = await this.supabase
      .from("webrtc_signals")
      .select("id, kind, payload")
      .eq("lesson_id", this.lessonId)
      .eq("recipient_id", this.selfId)
      .order("id", { ascending: true });

    for (const row of data ?? []) {
      await this.consume({ id: row.id, kind: row.kind as SignalKind, payload: row.payload }, onSignal);
    }
  }

  private async consume(
    signal: Signal,
    onSignal: (signal: Signal) => void | Promise<void>,
  ): Promise<void> {
    if (this.closed) return;
    // Delete first: a handler that throws must not leave the row to replay forever.
    await this.supabase.from("webrtc_signals").delete().eq("id", signal.id);
    await onSignal(signal);
  }

  async send(kind: SignalKind, payload: unknown): Promise<void> {
    if (this.closed) return;
    const { error } = await this.supabase.from("webrtc_signals").insert({
      lesson_id: this.lessonId,
      sender_id: this.selfId,
      recipient_id: this.peerId,
      kind,
      payload: payload as never,
    });
    if (error) throw new Error(`시그널 전송 실패: ${error.message}`);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.send("bye", {});
    } catch {
      // The peer may already be gone; nothing useful to do.
    }
    if (this.channel) await this.supabase.removeChannel(this.channel);
    this.channel = null;
  }
}
