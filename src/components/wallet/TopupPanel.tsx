"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startTopupAction, confirmTopupAction } from "@/app/actions/payment";
import { Alert, Button } from "@/components/ui";
import {
  MINUTES_PER_HOUR,
  PRICE_KRW_PER_HOUR,
  TOPUP_MAX_HOURS,
  TOPUP_MIN_HOURS,
  formatKrw,
  formatMinutes,
} from "@/lib/domain";
import { cn } from "@/lib/cn";
import type { Enums } from "@/lib/supabase/database.types";

const PRESETS = [1, 5, 10, 20];

export function TopupPanel({
  methods,
  mockMode,
}: {
  methods: { method: Enums<"payment_method">; label: string; enabled: boolean }[];
  mockMode: boolean;
}) {
  const router = useRouter();
  const [hours, setHours] = useState(5);
  const [method, setMethod] = useState<Enums<"payment_method">>(
    methods.find((m) => m.enabled)?.method ?? "mock",
  );
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const amount = hours * PRICE_KRW_PER_HOUR;

  function pay() {
    setError(null);
    setDone(null);
    start(async () => {
      const started = await startTopupAction({ hours, method });
      if (!started.ok) {
        setError(started.message);
        return;
      }

      const { instruction, orderId } = started.data;

      if (instruction.type === "redirect") {
        window.location.href = instruction.url;
        return;
      }

      if (instruction.type === "sdk") {
        // A real PG widget would be mounted here. Until a provider is wired up
        // this branch is unreachable, but it keeps the contract explicit.
        setError(
          `${instruction.provider} 결제창을 띄우려면 클라이언트 SDK 연동이 필요합니다. ` +
            "src/components/wallet/TopupPanel.tsx 의 sdk 분기를 완성해 주세요.",
        );
        return;
      }

      // `settled` — the mock provider. Confirm straight away.
      const confirmed = await confirmTopupAction(orderId);
      if (!confirmed.ok) {
        setError(confirmed.message);
        return;
      }
      setDone(`${formatMinutes(confirmed.data.minutes)}이 충전되었습니다.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {mockMode ? (
        <Alert tone="warn">
          현재 <strong>테스트 결제 모드</strong>입니다. 실제 청구 없이 즉시 충전됩니다. 결제사 계약
          후 <code>PAYMENT_PROVIDER</code> 환경 변수를 바꾸면 실제 결제로 전환됩니다.
        </Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">{done}</Alert> : null}

      <div>
        <p className="mb-2 text-sm font-semibold">충전할 시간</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setHours(value)}
              className={cn(
                "rounded-xl border px-4 py-3 text-center transition-colors",
                hours === value
                  ? "border-brand-600 bg-brand-50 dark:bg-brand-950"
                  : "border-app surface hover:surface-muted",
              )}
            >
              <span className="block font-bold">{value}시간</span>
              <span className="block text-xs text-muted">
                {formatKrw(value * PRICE_KRW_PER_HOUR)}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            aria-label="1시간 줄이기"
            onClick={() => setHours((h) => Math.max(TOPUP_MIN_HOURS, h - 1))}
            disabled={hours <= TOPUP_MIN_HOURS}
            className="h-10 w-10 rounded-full border border-app text-lg disabled:opacity-40"
          >
            −
          </button>
          <span className="min-w-24 text-center text-lg font-bold">{hours}시간</span>
          <button
            type="button"
            aria-label="1시간 늘리기"
            onClick={() => setHours((h) => Math.min(TOPUP_MAX_HOURS, h + 1))}
            disabled={hours >= TOPUP_MAX_HOURS}
            className="h-10 w-10 rounded-full border border-app text-lg disabled:opacity-40"
          >
            +
          </button>
          <span className="text-sm text-muted">
            1시간 단위로만 충전할 수 있습니다 (최소 {TOPUP_MIN_HOURS}시간)
          </span>
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold">결제 수단</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {methods.map((m) => (
            <button
              key={m.method}
              type="button"
              disabled={!m.enabled}
              onClick={() => setMethod(m.method)}
              className={cn(
                "rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors",
                method === m.method
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-app surface hover:surface-muted",
                !m.enabled && "cursor-not-allowed opacity-40",
              )}
            >
              {m.label}
              {!m.enabled ? <span className="block text-[10px] font-normal">준비 중</span> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl surface-muted p-4">
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">충전 시간</dt>
            <dd className="font-semibold">{formatMinutes(hours * MINUTES_PER_HOUR)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">단가</dt>
            <dd>{formatKrw(PRICE_KRW_PER_HOUR)} / 시간</dd>
          </div>
          <div className="flex justify-between border-t border-app pt-1.5 text-base">
            <dt className="font-semibold">결제 금액</dt>
            <dd className="font-bold">{formatKrw(amount)}</dd>
          </div>
        </dl>
      </div>

      <Button size="lg" className="w-full" onClick={pay} disabled={pending}>
        {pending ? "처리 중…" : `${formatKrw(amount)} 결제하기`}
      </Button>
    </div>
  );
}
