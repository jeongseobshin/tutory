"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useCall } from "@/lib/webrtc/useCall";
import { hasTurn } from "@/lib/webrtc/ice";
import { endLessonAction } from "@/app/actions/lesson";
import { VideoStage } from "./VideoStage";
import { CallControls } from "./CallControls";
import { ChatPanel } from "./ChatPanel";
import { FeedbackPanel } from "./FeedbackPanel";
import { cn } from "@/lib/cn";
import { Alert } from "@/components/ui";

export interface ClassroomProps {
  lessonId: string;
  self: { id: string; name: string; avatar: string | null; isTeacher: boolean };
  peer: { id: string; name: string; avatar: string | null };
  timezone: string;
  /** Scheduled start, used for the elapsed timer and the over-run warning. */
  startsAtIso: string;
  durationMinutes: number;
  /** True once the lesson row is `live`. */
  started: boolean;
}

type Tab = "chat" | "feedback";

function useElapsedSeconds(startedAtMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, Math.floor((now - startedAtMs) / 1000));
}

/**
 * Screen sharing is a browser capability, so it can only be decided in the
 * browser. Node 18+ defines a global `navigator` without `mediaDevices`, so a
 * bare `typeof navigator !== "undefined"` check throws during server render —
 * and starting false keeps the first client paint matching the server's.
 */
function useCanShareScreen(): boolean {
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(
      typeof navigator !== "undefined" &&
        typeof navigator.mediaDevices?.getDisplayMedia === "function",
    );
  }, []);
  return canShare;
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function Classroom({
  lessonId,
  self,
  peer,
  timezone,
  startsAtIso,
  durationMinutes,
}: ClassroomProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("chat");
  const [panelOpen, setPanelOpen] = useState(true);
  const [ending, startEnding] = useTransition();
  const [endError, setEndError] = useState<string | null>(null);
  const canShareScreen = useCanShareScreen();

  const startedAtMs = useMemo(() => {
    // Elapsed time runs from the scheduled start, or from now if we joined early,
    // so the clock never shows a negative or wildly inflated number.
    const scheduled = new Date(startsAtIso).getTime();
    return Math.min(scheduled, Date.now());
  }, [startsAtIso]);

  const elapsed = useElapsedSeconds(startedAtMs);
  const overrun = elapsed > durationMinutes * 60;

  const call = useCall({
    lessonId,
    selfId: self.id,
    peerId: peer.id,
    // Exactly one side must be polite; the student yields.
    polite: !self.isTeacher,
    enabled: true,
  });

  function leave() {
    void call.hangUp().then(() => router.push(self.isTeacher ? "/teacher/schedule" : "/lessons"));
  }

  function end() {
    setEndError(null);
    startEnding(async () => {
      const result = await endLessonAction(lessonId);
      if (!result.ok) {
        setEndError(result.message);
        return;
      }
      await call.hangUp();
      router.push(`/lessons/${lessonId}`);
    });
  }

  return (
    <div className="room-shell flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{peer.name} 선생님과의 수업</p>
          <p className="text-xs text-muted">
            <span className={cn("font-mono", overrun && "text-amber-400")}>{clock(elapsed)}</span>
            {" / "}
            {durationMinutes}분
            {overrun ? " · 예정 시간을 초과했습니다" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold lg:hidden"
        >
          {panelOpen ? "영상 크게" : "채팅 열기"}
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 lg:flex-row">
        <main className={cn("min-h-0 flex-1", panelOpen && "hidden lg:block")}>
          <div className="h-full">
            <VideoStage
              localStream={call.localStream}
              remoteStream={call.remoteStream}
              peerName={peer.name}
              peerAvatar={peer.avatar}
              phase={call.phase}
              peerPresent={call.peerPresent}
              remoteCameraOn={call.remoteCameraOn}
              remoteMicOn={call.remoteMicOn}
              cameraOn={call.cameraOn}
              micOn={call.micOn}
              sharingScreen={call.sharingScreen}
            />
          </div>
        </main>

        <aside
          className={cn(
            "flex min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-app surface lg:w-[380px]",
            !panelOpen && "hidden lg:flex",
          )}
        >
          <div className="flex shrink-0 border-b border-app">
            {(["chat", "feedback"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  "flex-1 px-4 py-3 text-sm font-semibold transition-colors",
                  tab === key
                    ? "border-b-2 border-brand-500 text-brand-400"
                    : "text-muted hover:text-[var(--text)]",
                )}
              >
                {key === "chat" ? "채팅" : "실시간 피드백"}
              </button>
            ))}
          </div>

          {tab === "chat" ? (
            <ChatPanel
              lessonId={lessonId}
              self={{ id: self.id, name: self.name, avatar: self.avatar }}
              peer={peer}
              timezone={timezone}
              className="flex-1"
            />
          ) : (
            <FeedbackPanel
              lessonId={lessonId}
              isTeacher={self.isTeacher}
              elapsedSeconds={elapsed}
              className="flex-1"
            />
          )}
        </aside>
      </div>

      <footer className="shrink-0 space-y-2 px-4 pb-4">
        {call.error ? <Alert tone="error">{call.error}</Alert> : null}
        {endError ? <Alert tone="error">{endError}</Alert> : null}
        {call.phase === "reconnecting" && !hasTurn() ? (
          <Alert tone="warn">
            연결이 불안정합니다. 이 서버에는 TURN 릴레이가 설정되어 있지 않아 일부 네트워크에서는
            직접 연결이 어려울 수 있습니다.
          </Alert>
        ) : null}
        <CallControls
          micOn={call.micOn}
          cameraOn={call.cameraOn}
          sharingScreen={call.sharingScreen}
          canShareScreen={canShareScreen}
          onToggleMic={call.toggleMic}
          onToggleCamera={call.toggleCamera}
          onToggleScreen={() =>
            call.sharingScreen ? void call.stopScreenShare() : void call.startScreenShare()
          }
          onLeave={leave}
          onEnd={end}
          canEnd={self.isTeacher}
          ending={ending}
        />
      </footer>
    </div>
  );
}
