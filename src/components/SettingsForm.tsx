"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProfileAction } from "@/app/actions/auth";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { COMMON_TIMEZONES } from "@/lib/time";
import type { Tables } from "@/lib/supabase/database.types";

export function SettingsForm({ profile }: { profile: Tables<"profiles"> }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      action={(formData) => {
        setError(null);
        setSaved(false);
        start(async () => {
          const result = await updateProfileAction(formData);
          if (!result.ok) {
            setError(result.message);
            return;
          }
          setSaved(true);
          router.refresh();
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">저장했습니다.</Alert> : null}

      <Field label="이름" htmlFor="fullName">
        <Input id="fullName" name="fullName" defaultValue={profile.full_name} required maxLength={60} />
      </Field>

      <Field
        label="시간대"
        htmlFor="timezone"
        hint="모든 수업 시간이 이 시간대로 표시됩니다."
      >
        <Select id="timezone" name="timezone" defaultValue={profile.timezone}>
          {COMMON_TIMEZONES.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="국가" htmlFor="country">
        <Input id="country" name="country" defaultValue={profile.country ?? ""} maxLength={60} />
      </Field>

      <Field label="소개" htmlFor="bio">
        <Textarea id="bio" name="bio" rows={4} defaultValue={profile.bio ?? ""} maxLength={1000} />
      </Field>

      <Button type="submit" disabled={pending}>
        {pending ? "저장 중…" : "저장"}
      </Button>
    </form>
  );
}
