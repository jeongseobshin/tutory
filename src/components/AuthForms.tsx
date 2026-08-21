"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signInAction, signUpAction } from "@/app/actions/auth";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { COMMON_TIMEZONES } from "@/lib/time";

function guessTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return (COMMON_TIMEZONES as readonly string[]).includes(zone) ? zone : "Asia/Seoul";
  } catch {
    return "Asia/Seoul";
  }
}

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      action={(formData) => {
        setError(null);
        start(async () => {
          const result = await signInAction(formData);
          if (!result.ok) {
            setError(result.message);
            return;
          }
          router.push(result.data.next);
          router.refresh();
        });
      }}
    >
      <input type="hidden" name="next" value={params.get("next") ?? ""} />
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Field label="이메일" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="비밀번호" htmlFor="password">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </Field>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "로그인 중…" : "로그인"}
      </Button>

      <p className="text-center text-sm text-muted">
        아직 계정이 없으신가요?{" "}
        <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
          가입하기
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm() {
  const params = useSearchParams();
  const router = useRouter();
  const initialRole = params.get("role") === "teacher" ? "teacher" : "student";
  const [role, setRole] = useState<"student" | "teacher">(initialRole);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  if (sent) {
    return (
      <Alert tone="success">
        가입 확인 메일을 보냈습니다. 메일의 링크를 눌러 인증을 마치면 로그인할 수 있습니다.
      </Alert>
    );
  }

  return (
    <form
      className="space-y-4"
      action={(formData) => {
        setError(null);
        start(async () => {
          const result = await signUpAction(formData);
          if (!result.ok) {
            setError(result.message);
            return;
          }
          if (result.data.needsEmailConfirm) {
            setSent(true);
            return;
          }
          router.push(role === "teacher" ? "/teacher/profile" : "/teachers");
          router.refresh();
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">어떤 계정으로 시작할까요?</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["student", "teacher"] as const).map((value) => (
            <label
              key={value}
              className={`cursor-pointer rounded-xl border p-3 text-center text-sm font-semibold transition-colors ${
                role === value
                  ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-100"
                  : "border-app surface text-muted"
              }`}
            >
              <input
                type="radio"
                name="role"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="sr-only"
              />
              {value === "student" ? "학생" : "선생님"}
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="이름" htmlFor="fullName">
        <Input id="fullName" name="fullName" autoComplete="name" required maxLength={60} />
      </Field>
      <Field label="이메일" htmlFor="signup-email">
        <Input id="signup-email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="비밀번호" htmlFor="signup-password" hint="8자 이상">
        <Input
          id="signup-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </Field>
      <Field label="시간대" htmlFor="timezone" hint="수업 시간이 이 시간대로 표시됩니다.">
        <Select id="timezone" name="timezone" defaultValue={guessTimezone()}>
          {COMMON_TIMEZONES.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </Select>
      </Field>

      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "가입 중…" : "가입하기"}
      </Button>

      <p className="text-center text-sm text-muted">
        이미 계정이 있으신가요?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          로그인
        </Link>
      </p>
    </form>
  );
}
