"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelLessonAction, markNoShowAction } from "@/app/actions/lesson";
import { withdrawBookingAction } from "@/app/actions/booking";
import { Alert, Button, Textarea } from "@/components/ui";
import { cancellationOutcome, formatMinutes } from "@/lib/domain";

export function CancelLessonButton({
  lessonId,
  startsAtIso,
  durationMinutes,
  role,
}: {
  lessonId: string;
  startsAtIso: string;
  durationMinutes: number;
  role: "student" | "teacher";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const outcome = cancellationOutcome(
    { startsAt: new Date(startsAtIso), durationMinutes },
    role,
    new Date(),
  );

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        수업 취소
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2 rounded-xl surface-muted p-3">
      <p className="text-sm font-semibold">이 수업을 취소할까요?</p>
      <p className="text-xs text-muted">
        {role === "teacher"
          ? `학생에게 ${formatMinutes(durationMinutes)}이 전액 환불됩니다.`
          : outcome.lateCancel
            ? `시작 12시간 이내라 ${formatMinutes(outcome.refundMinutes)}만 환불되고 ${formatMinutes(outcome.forfeitedMinutes)}은 차감됩니다.`
            : `${formatMinutes(outcome.refundMinutes)}이 전액 환불됩니다.`}
      </p>
      <Textarea
        rows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="취소 사유 (선택)"
        className="text-sm"
      />
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex gap-2">
        <Button
          variant="danger"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await cancelLessonAction(lessonId, reason);
              if (!result.ok) {
                setError(result.message);
                return;
              }
              setOpen(false);
              router.refresh();
            })
          }
        >
          {pending ? "취소 중…" : "네, 취소합니다"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          돌아가기
        </Button>
      </div>
    </div>
  );
}

export function WithdrawRequestButton({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await withdrawBookingAction(requestId);
            if (!result.ok) {
              setError(result.message);
              return;
            }
            router.refresh();
          })
        }
      >
        {pending ? "취소 중…" : "신청 취소"}
      </Button>
      {error ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}

export function MarkNoShowButton({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await markNoShowAction(lessonId);
            if (!result.ok) {
              setError(result.message);
              return;
            }
            router.refresh();
          })
        }
      >
        {pending ? "처리 중…" : "학생 노쇼 처리"}
      </Button>
      {error ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
