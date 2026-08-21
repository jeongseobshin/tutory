"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adjustStudentCreditAction } from "@/app/actions/master";
import { Button, Input } from "@/components/ui";
import { LESSON_STEP_MINUTES, formatMinutes } from "@/lib/domain";

/**
 * Goodwill credit and corrections. Every change is written to the ledger with
 * the reason, so a wallet can always be reconciled after the fact.
 */
export function CreditAdjuster({ studentId, name }: { studentId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(LESSON_STEP_MINUTES);
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        시간 조정
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2 rounded-xl surface-muted p-3 text-left">
      <p className="text-sm font-semibold">{name} 님의 수업시간 조정</p>
      {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
      {done ? <p className="text-xs text-brand-600 dark:text-brand-400">{done}</p> : null}

      <div className="flex items-center gap-2">
        <Input
          type="number"
          step={LESSON_STEP_MINUTES}
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          className="w-28 text-right"
          aria-label="조정할 분"
        />
        <span className="text-sm text-muted">분 (음수는 회수)</span>
      </div>

      <Input
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="조정 사유 (원장에 기록됩니다)"
        maxLength={200}
      />

      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending || !memo.trim() || minutes === 0 || minutes % LESSON_STEP_MINUTES !== 0}
          onClick={() => {
            setError(null);
            setDone(null);
            start(async () => {
              const result = await adjustStudentCreditAction(studentId, minutes, memo);
              if (!result.ok) {
                setError(result.message);
                return;
              }
              setDone(`반영됨 · 현재 ${formatMinutes(result.data.balanceMinutes)}`);
              setMemo("");
              router.refresh();
            });
          }}
        >
          {pending ? "처리 중…" : "적용"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          닫기
        </Button>
      </div>
    </div>
  );
}
