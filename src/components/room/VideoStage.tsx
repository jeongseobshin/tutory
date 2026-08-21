"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { Avatar, Spinner } from "@/components/ui";
import type { CallPhase } from "@/lib/webrtc/useCall";

function useStream(stream: MediaStream | null) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
  }, [stream]);
  return ref;
}

const PHASE_LABEL: Record<CallPhase, string> = {
  idle: "준비 중",
  requesting_media: "카메라·마이크 권한을 요청하고 있습니다",
  connecting: "상대방을 기다리는 중",
  connected: "연결됨",
  reconnecting: "연결이 불안정합니다. 다시 연결하는 중",
  failed: "연결에 실패했습니다",
  ended: "통화가 종료되었습니다",
};

export function VideoStage({
  localStream,
  remoteStream,
  peerName,
  peerAvatar,
  phase,
  peerPresent,
  remoteCameraOn,
  remoteMicOn,
  cameraOn,
  micOn,
  sharingScreen,
}: {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  peerName: string;
  peerAvatar: string | null;
  phase: CallPhase;
  peerPresent: boolean;
  remoteCameraOn: boolean;
  remoteMicOn: boolean;
  cameraOn: boolean;
  micOn: boolean;
  sharingScreen: boolean;
}) {
  const localRef = useStream(localStream);
  const remoteRef = useStream(remoteStream);
  const hasRemoteVideo = (remoteStream?.getVideoTracks().length ?? 0) > 0 && remoteCameraOn;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl bg-black">
      <video
        ref={remoteRef}
        autoPlay
        playsInline
        className={cn("h-full w-full object-contain", hasRemoteVideo ? "opacity-100" : "opacity-0")}
      />

      {!hasRemoteVideo ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-white/90">
          <Avatar name={peerName} src={peerAvatar} size="xl" />
          <div className="text-center">
            <p className="text-lg font-semibold">{peerName}</p>
            <p className="mt-1 flex items-center justify-center gap-2 text-sm text-white/60">
              {phase === "connected" && !remoteCameraOn ? (
                "카메라를 껐습니다"
              ) : (
                <>
                  {phase === "connecting" || phase === "reconnecting" ? <Spinner /> : null}
                  {peerPresent && phase !== "connected" ? "연결하는 중" : PHASE_LABEL[phase]}
                </>
              )}
            </p>
          </div>
        </div>
      ) : null}

      {phase === "connected" && !remoteMicOn ? (
        <span className="absolute left-4 top-4 rounded-full bg-black/60 px-3 py-1.5 text-xs font-semibold text-white">
          🔇 {peerName} 음소거
        </span>
      ) : null}

      {/* Self view. Mirrored, unless it is a screen share. */}
      <div className="absolute bottom-4 right-4 aspect-video w-32 overflow-hidden rounded-xl border border-white/15 bg-black shadow-lg sm:w-44 md:w-56">
        <video
          ref={localRef}
          autoPlay
          playsInline
          muted
          className={cn(
            "h-full w-full object-cover",
            !sharingScreen && "-scale-x-100",
            !cameraOn && !sharingScreen && "opacity-0",
          )}
        />
        {!cameraOn && !sharingScreen ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-white/70">
            카메라 꺼짐
          </div>
        ) : null}
        {!micOn ? (
          <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
            🔇
          </span>
        ) : null}
      </div>
    </div>
  );
}
