"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { respondToBookingAction } from "@/app/actions/booking";
import { Alert, Button, Textarea } from "@/components/ui";

export function RequestActions({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "declining">("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function respond(accept: boolean) {
    setError(null);
    start(async () => {
      const result = await respondToBookingAction(requestId, accept, note);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="w-full space-y-2 sm:w-64">
      {error ? <Alert tone="error">{error}</Alert> : null}

      {mode === "declining" ? (
        <>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="거절 사유 (학생에게 전달됩니다)"
            className="text-sm"
          />
          <div className="flex gap-2">
            <Button variant="danger" size="sm" disabled={pending} onClick={() => respond(false)}>
              {pending ? "처리 중…" : "거절하기"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setMode("idle")}>
              돌아가기
            </Button>
          </div>
        </>
      ) : (
        <>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="학생에게 남길 메시지 (선택)"
            className="text-sm"
          />
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" disabled={pending} onClick={() => respond(true)}>
              {pending ? "처리 중…" : "수락"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setMode("declining")}>
              거절
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
