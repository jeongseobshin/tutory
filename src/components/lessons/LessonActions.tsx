"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelLessonAction, markNoShowAction } from "@/app/actions/lesson";
import Link from "next/link";
import { respondToCounterAction, withdrawBookingAction } from "@/app/actions/booking";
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

export function CounterOfferActions({
  requestId,
  totalMinutes,
  availableMinutes: available,
}: {
  requestId: string;
  totalMinutes: number;
  availableMinutes: number;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const shortfall = Math.max(0, totalMinutes - available);

  function respond(accept: boolean) {
    setError(null);
    start(async () => {
      const result = await respondToCounterAction(requestId, accept, note);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="w-full space-y-2 sm:w-56">
      {error ? <Alert tone="error">{error}</Alert> : null}

      {shortfall > 0 ? (
        <Alert tone="warn">
          수락하려면 {formatMinutes(shortfall)}이 더 필요합니다.{" "}
          <Link href="/wallet" className="font-semibold underline">
            충전하기 →
          </Link>
        </Alert>
      ) : null}

      {declining ? (
        <>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="거절 사유 (선택)"
            className="text-sm"
          />
          <div className="flex gap-2">
            <Button variant="danger" size="sm" disabled={pending} onClick={() => respond(false)}>
              {pending ? "처리 중…" : "거절하기"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDeclining(false)}>
              돌아가기
            </Button>
          </div>
        </>
      ) : (
        <div className="flex gap-2">
          <Button
            size="sm"
            className="flex-1"
            disabled={pending || shortfall > 0}
            onClick={() => respond(true)}
          >
            {pending ? "처리 중…" : "이 시간으로 수락"}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDeclining(true)}>
            거절
          </Button>
        </div>
      )}
    </div>
  );
}
