"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { iceServers } from "./ice";
import { SignalingChannel, type Signal } from "./signaling";

export type CallPhase = "idle" | "requesting_media" | "connecting" | "connected" | "reconnecting" | "failed" | "ended";

export interface CallState {
  phase: CallPhase;
  error: string | null;
  peerPresent: boolean;
  micOn: boolean;
  cameraOn: boolean;
  sharingScreen: boolean;
  remoteMicOn: boolean;
  remoteCameraOn: boolean;
  /** False when signals are being polled because the websocket is unavailable. */
  realtimeSignalling: boolean;
}

export interface UseCallOptions {
  lessonId: string;
  selfId: string;
  peerId: string;
  /**
   * Exactly one side must be polite. The polite peer yields when both sides
   * offer at once, which is what keeps renegotiation (screen share) from
   * deadlocking. The student is polite by convention.
   */
  polite: boolean;
  enabled: boolean;
}

const INITIAL: CallState = {
  phase: "idle",
  error: null,
  peerPresent: false,
  micOn: true,
  cameraOn: true,
  sharingScreen: false,
  remoteMicOn: true,
  remoteCameraOn: true,
  realtimeSignalling: true,
};

export function useCall({ lessonId, selfId, peerId, polite, enabled }: UseCallOptions) {
  const [state, setState] = useState<CallState>(INITIAL);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const signalingRef = useRef<SignalingChannel | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const patch = useCallback((next: Partial<CallState>) => {
    setState((prev) => ({ ...prev, ...next }));
  }, []);

  // ---------------------------------------------------------------- teardown
  const teardown = useCallback(async () => {
    signalingRef.current?.close().catch(() => {});
    signalingRef.current = null;
    pcRef.current?.getSenders().forEach((s) => s.track?.stop());
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    remoteStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
  }, []);

  // ------------------------------------------------------------------ set-up
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // Guards against the offer/answer race described in `handleSignal`.
    let makingOffer = false;
    let ignoreOffer = false;

    async function start() {
      patch({ phase: "requesting_media", error: null });

      // getUserMedia only exists in a secure context. Saying so beats a
      // TypeError when the app is served over plain HTTP.
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        patch({
          phase: "failed",
          error:
            "이 브라우저에서는 카메라·마이크를 사용할 수 없습니다. HTTPS 주소로 접속했는지 확인해 주세요.",
        });
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (e) {
        const err = e as DOMException;
        const message =
          err.name === "NotAllowedError"
            ? "카메라·마이크 권한이 거부되었습니다. 브라우저 주소창의 권한 설정을 확인해 주세요."
            : err.name === "NotFoundError"
              ? "사용할 수 있는 카메라 또는 마이크를 찾지 못했습니다."
              : `미디어 장치를 열 수 없습니다: ${err.message}`;
        if (!cancelled) patch({ phase: "failed", error: message });
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      cameraTrackRef.current = stream.getVideoTracks()[0] ?? null;
      setLocalStream(stream);

      const pc = new RTCPeerConnection({ iceServers: iceServers(), bundlePolicy: "max-bundle" });
      pcRef.current = pc;

      for (const track of stream.getTracks()) {
        const sender = pc.addTrack(track, stream);
        if (track.kind === "video") videoSenderRef.current = sender;
      }

      const remote = new MediaStream();
      remoteStreamRef.current = remote;
      setRemoteStream(remote);

      pc.ontrack = (event) => {
        for (const track of event.streams[0]?.getTracks() ?? [event.track]) {
          if (!remote.getTracks().includes(track)) remote.addTrack(track);
          track.onmute = () =>
            patch(track.kind === "audio" ? { remoteMicOn: false } : { remoteCameraOn: false });
          track.onunmute = () =>
            patch(track.kind === "audio" ? { remoteMicOn: true } : { remoteCameraOn: true });
        }
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      pc.onconnectionstatechange = () => {
        switch (pc.connectionState) {
          case "connected":
            patch({ phase: "connected", error: null });
            // Signalling goes quiet once connected; slow the sweep down.
            signaling.relax(handleSignal);
            break;
          case "disconnected":
            patch({ phase: "reconnecting" });
            break;
          case "failed":
            // An ICE restart recovers most network changes (wifi -> LTE).
            patch({ phase: "reconnecting" });
            pc.restartIce();
            break;
          case "closed":
            patch({ phase: "ended" });
            break;
        }
      };

      const signaling = new SignalingChannel(lessonId, selfId, peerId);
      signalingRef.current = signaling;

      pc.onicecandidate = ({ candidate }) => {
        if (candidate) void signaling.send("ice", candidate.toJSON()).catch(() => {});
      };

      pc.onnegotiationneeded = async () => {
        try {
          makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) await signaling.send("offer", pc.localDescription.toJSON());
        } catch (e) {
          if (!cancelled) patch({ error: `연결 협상에 실패했습니다: ${(e as Error).message}` });
        } finally {
          makingOffer = false;
        }
      };

      // Perfect negotiation: both sides may offer at once, and the polite peer
      // rolls back rather than both stalling in `have-local-offer`.
      // Declared as a function so `onconnectionstatechange` above can name it.
      async function handleSignal(signal: Signal) {
        if (!pcRef.current) return;
        try {
          if (signal.kind === "offer" || signal.kind === "answer") {
            const description = signal.payload as RTCSessionDescriptionInit;
            const collision =
              description.type === "offer" && (makingOffer || pc.signalingState !== "stable");
            ignoreOffer = !polite && collision;
            if (ignoreOffer) return;

            await pc.setRemoteDescription(description);
            if (description.type === "offer") {
              await pc.setLocalDescription();
              if (pc.localDescription) await signaling.send("answer", pc.localDescription.toJSON());
            }
          } else if (signal.kind === "ice") {
            try {
              await pc.addIceCandidate(signal.payload as RTCIceCandidateInit);
            } catch (e) {
              // A candidate for an offer we deliberately ignored is expected.
              if (!ignoreOffer) throw e;
            }
          } else if (signal.kind === "bye") {
            patch({ peerPresent: false, phase: "reconnecting" });
          }
        } catch (e) {
          if (!cancelled) patch({ error: `시그널 처리 실패: ${(e as Error).message}` });
        }
      }

      try {
        patch({ phase: "connecting" });
        await signaling.connect(handleSignal);
        if (!signaling.usingRealtime && !cancelled) {
          // Worth knowing: the call still works, just with slower setup.
          patch({ realtimeSignalling: false });
        }
      } catch (e) {
        if (!cancelled) patch({ phase: "failed", error: (e as Error).message });
        return;
      }

      // Presence tells us when to show "상대방이 입장했습니다" and gives the
      // impolite peer a moment to (re)offer if it joined first.
      const supabase = createClient();
      const presence = supabase.channel(`room:${lessonId}`, {
        config: { presence: { key: selfId } },
      });
      presence
        .on("presence", { event: "sync" }, () => {
          const others = Object.keys(presence.presenceState()).filter((k) => k !== selfId);
          patch({ peerPresent: others.length > 0 });
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") await presence.track({ at: Date.now() });
        });

      return () => {
        void supabase.removeChannel(presence);
      };
    }

    const cleanupPromise = start();

    return () => {
      cancelled = true;
      void cleanupPromise.then((fn) => fn?.());
      void teardown();
    };
  }, [enabled, lessonId, selfId, peerId, polite, patch, teardown]);

  // ----------------------------------------------------------------- controls
  const toggleMic = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    patch({ micOn: track.enabled });
  }, [patch]);

  const toggleCamera = useCallback(() => {
    const track = cameraTrackRef.current;
    if (!track) return;
    track.enabled = !track.enabled;
    patch({ cameraOn: track.enabled });
  }, [patch]);

  const stopScreenShare = useCallback(async () => {
    const camera = cameraTrackRef.current;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (camera && videoSenderRef.current) await videoSenderRef.current.replaceTrack(camera);
    patch({ sharingScreen: false });
  }, [patch]);

  const startScreenShare = useCallback(async () => {
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = screen.getVideoTracks()[0];
      if (!track || !videoSenderRef.current) return;
      screenStreamRef.current = screen;
      // replaceTrack keeps the existing m-line, so no renegotiation is needed.
      await videoSenderRef.current.replaceTrack(track);
      track.onended = () => void stopScreenShare();
      patch({ sharingScreen: true });
    } catch (e) {
      const err = e as DOMException;
      // The user closing the picker is not an error worth surfacing.
      if (err.name !== "NotAllowedError" && err.name !== "AbortError") {
        patch({ error: `화면 공유를 시작할 수 없습니다: ${err.message}` });
      }
    }
  }, [patch, stopScreenShare]);

  const hangUp = useCallback(async () => {
    await teardown();
    patch({ phase: "ended" });
  }, [teardown, patch]);

  return {
    ...state,
    localStream,
    remoteStream,
    toggleMic,
    toggleCamera,
    startScreenShare,
    stopScreenShare,
    hangUp,
  };
}
