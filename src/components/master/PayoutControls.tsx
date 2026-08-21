"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  generatePayoutsAction,
  setPayoutStatusAction,
  setTeacherPublishedAction,
  setTeacherRateAction,
} from "@/app/actions/master";
import { Alert, Button, Field, Input } from "@/components/ui";
import { formatKrw } from "@/lib/domain";
import type { Enums } from "@/lib/supabase/database.types";

export function GeneratePayoutsForm({
  defaultStart,
  defaultEnd,
}: {
  defaultStart: string;
  defaultEnd: string;
}) {
  const router = useRouter();
  const [periodStart, setStart] = useState(defaultStart);
  const [periodEnd, setEnd] = useState(defaultEnd);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {result ? <Alert tone="success">{result}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="시작일 (포함)" htmlFor="periodStart">
          <Input
            id="periodStart"
            type="date"
            value={periodStart}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field label="종료일 (미포함)" htmlFor="periodEnd">
          <Input
            id="periodEnd"
            type="date"
            value={periodEnd}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>

      <Button
        disabled={pending}
        onClick={() => {
          setError(null);
          setResult(null);
          start(async () => {
            const outcome = await generatePayoutsAction({ periodStart, periodEnd });
            if (!outcome.ok) {
              setError(outcome.message);
              return;
            }
            const total = outcome.data.reduce((s, p) => s + p.amount_krw, 0);
            setResult(
              outcome.data.length === 0
                ? "이 기간에 새로 정산할 수업이 없습니다."
                : `선생님 ${outcome.data.length}명 · 총 ${formatKrw(total)} 정산 내역을 생성했습니다.`,
            );
            router.refresh();
          });
        }}
      >
        {pending ? "정산 중…" : "정산 내역 생성"}
      </Button>
      <p className="text-xs text-muted">
        이미 정산된 수업은 다시 포함되지 않으므로, 같은 기간을 여러 번 눌러도 중복 지급되지 않습니다.
      </p>
    </div>
  );
}

export function PayoutStatusButtons({
  payoutId,
  status,
}: {
  payoutId: string;
  status: Enums<"payout_status">;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function move(next: Enums<"payout_status">) {
    setError(null);
    start(async () => {
      const result = await setPayoutStatusAction(payoutId, next);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1.5">
        {status === "draft" ? (
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => move("approved")}>
            승인
          </Button>
        ) : null}
        {status !== "paid" ? (
          <Button size="sm" disabled={pending} onClick={() => move("paid")}>
            지급 완료
          </Button>
        ) : null}
      </div>
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}

export function TeacherRateEditor({
  teacherId,
  rate,
  published,
}: {
  teacherId: string;
  rate: number;
  published: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(String(rate));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
      {saved ? <span className="text-xs text-brand-600 dark:text-brand-400">저장됨</span> : null}
      <Input
        type="number"
        step={1000}
        min={0}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(false);
        }}
        className="w-32 text-right"
        aria-label="시간당 정산 단가"
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || Number(value) === rate}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await setTeacherRateAction(teacherId, Number(value));
            if (!result.ok) {
              setError(result.message);
              return;
            }
            setSaved(true);
            router.refresh();
          });
        }}
      >
        단가 저장
      </Button>
      <Button
        size="sm"
        variant={published ? "ghost" : "primary"}
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await setTeacherPublishedAction(teacherId, !published);
            if (!result.ok) {
              setError(result.message);
              return;
            }
            router.refresh();
          });
        }}
      >
        {published ? "비공개 전환" : "공개 승인"}
      </Button>
    </div>
  );
}
