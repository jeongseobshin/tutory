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
/** How often to sweep for signals the realtime channel did not deliver. */
const POLL_INTERVAL_MS = 1500;
/** ...and once the peers are talking, a slower safety net for ICE restarts. */
const IDLE_POLL_INTERVAL_MS = 6000;

export class SignalingChannel {
  private readonly supabase = createClient();
  private channel: RealtimeChannel | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  private closed = false;
  /** True when the realtime subscription is live; false means polling only. */
  private realtime = false;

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

    // Realtime gives sub-second delivery, but a blocked websocket or a brief
    // outage must not make the room unusable — polling the same RLS-protected
    // table is slower yet always available, so the call still connects.
    this.realtime = await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 5000);
      this.channel!.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          clearTimeout(timeout);
          resolve(true);
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(timeout);
          resolve(false);
        }
      });
    });

    await this.drain(onSignal);
    this.startPolling(onSignal, POLL_INTERVAL_MS);
  }

  /** True when signals are arriving over the websocket rather than by polling. */
  get usingRealtime(): boolean {
    return this.realtime;
  }

  private startPolling(onSignal: (signal: Signal) => void | Promise<void>, intervalMs: number) {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.closed) return;
    this.pollTimer = setInterval(() => {
      void this.drain(onSignal);
    }, intervalMs);
  }

  /**
   * Called once the peers are connected: signalling is quiet from here on, so
   * back the sweep off to a rate that only needs to catch an ICE restart.
   */
  relax(onSignal: (signal: Signal) => void | Promise<void>) {
    this.startPolling(onSignal, IDLE_POLL_INTERVAL_MS);
  }

  /** Anything waiting in the table: sent before we subscribed, or missed. */
  private async drain(onSignal: (signal: Signal) => void | Promise<void>): Promise<void> {
    // One sweep at a time, or a slow handler would let sweeps overlap and
    // deliver the same signal twice.
    if (this.draining || this.closed) return;
    this.draining = true;
    try {
      await this.drainOnce(onSignal);
    } finally {
      this.draining = false;
    }
  }

  private async drainOnce(onSignal: (signal: Signal) => void | Promise<void>): Promise<void> {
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
    // Claim the row by deleting it. Whoever the delete actually affects is the
    // one that handles it, so a realtime event and a poll racing on the same
    // signal cannot both deliver it.
    const { data: claimed } = await this.supabase
      .from("webrtc_signals")
      .delete()
      .eq("id", signal.id)
      .select("id");
    if (!claimed || claimed.length === 0) return;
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
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    try {
      await this.send("bye", {});
    } catch {
      // The peer may already be gone; nothing useful to do.
    }
    if (this.channel) await this.supabase.removeChannel(this.channel);
    this.channel = null;
  }
}
