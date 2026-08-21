"use client";

import { cn } from "@/lib/cn";

function ControlButton({
  active,
  // "toggle" is a plain on/off control; "mute" turns red when off, because a
  // muted mic or a dark camera is something the user needs to notice.
  kind = "toggle",
  label,
  icon,
  onClick,
  disabled,
}: {
  active?: boolean;
  kind?: "toggle" | "mute";
  label: string;
  icon: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-12 w-12 items-center justify-center rounded-full text-lg transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
        active
          ? "bg-white/15 text-white hover:bg-white/25"
          : kind === "mute"
            ? "bg-red-500/25 text-red-200 hover:bg-red-500/35"
            : "bg-white/5 text-white/60 hover:bg-white/15",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span aria-hidden>{icon}</span>
    </button>
  );
}

export function CallControls({
  micOn,
  cameraOn,
  sharingScreen,
  canShareScreen,
  onToggleMic,
  onToggleCamera,
  onToggleScreen,
  onLeave,
  onEnd,
  canEnd,
  ending,
}: {
  micOn: boolean;
  cameraOn: boolean;
  sharingScreen: boolean;
  canShareScreen: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  onLeave: () => void;
  onEnd: () => void;
  canEnd: boolean;
  ending: boolean;
}) {
  return (
    <div className="flex items-center justify-center gap-3">
      <ControlButton
        active={micOn}
        kind="mute"
        label={micOn ? "마이크 끄기" : "마이크 켜기"}
        icon={micOn ? "🎙️" : "🔇"}
        onClick={onToggleMic}
      />
      <ControlButton
        active={cameraOn}
        kind="mute"
        label={cameraOn ? "카메라 끄기" : "카메라 켜기"}
        icon={cameraOn ? "📹" : "🚫"}
        onClick={onToggleCamera}
      />
      {canShareScreen ? (
        <ControlButton
          active={sharingScreen}
          label={sharingScreen ? "화면 공유 중지" : "화면 공유"}
          icon="🖥️"
          onClick={onToggleScreen}
        />
      ) : null}

      <div className="mx-1 h-8 w-px bg-white/15" aria-hidden />

      <button
        type="button"
        onClick={onLeave}
        className="rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
      >
        나가기
      </button>
      {canEnd ? (
        <button
          type="button"
          onClick={onEnd}
          disabled={ending}
          className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {ending ? "종료 중…" : "수업 종료"}
        </button>
      ) : null}
    </div>
  );
}
