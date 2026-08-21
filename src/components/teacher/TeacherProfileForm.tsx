"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateTeacherProfileAction } from "@/app/actions/teacher";
import { Alert, Badge, Button, Field, Input, Textarea } from "@/components/ui";
import type { Tables } from "@/lib/supabase/database.types";

const SUGGESTED = [
  "비즈니스",
  "회화",
  "IELTS",
  "TOEFL",
  "TOEIC",
  "면접 준비",
  "발음 교정",
  "어린이",
  "여행",
  "시험 대비",
];

function TagInput({
  label,
  hint,
  values,
  onChange,
  suggestions,
}: {
  label: string;
  hint?: string;
  values: string[];
  onChange: (next: string[]) => void;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");

  function add(value: string) {
    const trimmed = value.trim();
    if (!trimmed || values.includes(trimmed) || values.length >= 10) return;
    onChange([...values, trimmed]);
    setDraft("");
  }

  return (
    <Field label={label} hint={hint}>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {values.map((value) => (
            <button key={value} type="button" onClick={() => onChange(values.filter((v) => v !== value))}>
              <Badge tone="brand">{value} ✕</Badge>
            </button>
          ))}
        </div>
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }}
          placeholder="입력 후 Enter"
        />
        {suggestions ? (
          <div className="flex flex-wrap gap-1.5">
            {suggestions
              .filter((s) => !values.includes(s))
              .map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => add(s)}
                  className="rounded-full border border-app px-2.5 py-1 text-xs text-muted hover:surface-muted"
                >
                  + {s}
                </button>
              ))}
          </div>
        ) : null}
      </div>
    </Field>
  );
}

export function TeacherProfileForm({ teacher }: { teacher: Tables<"teacher_profiles"> }) {
  const router = useRouter();
  const [headline, setHeadline] = useState(teacher.headline);
  const [intro, setIntro] = useState(teacher.intro);
  const [videoUrl, setVideoUrl] = useState(teacher.intro_video_url ?? "");
  const [specialties, setSpecialties] = useState<string[]>(teacher.specialties);
  const [speaks, setSpeaks] = useState<string[]>(teacher.speaks_languages);
  const [nativeLanguage, setNativeLanguage] = useState(teacher.native_language);
  const [years, setYears] = useState(String(teacher.years_experience));
  const [published, setPublished] = useState(teacher.is_published);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const incomplete = !headline.trim() || !intro.trim() || specialties.length === 0;

  function save(nextPublished = published) {
    setError(null);
    setSaved(false);
    start(async () => {
      const result = await updateTeacherProfileAction({
        headline,
        intro,
        introVideoUrl: videoUrl,
        specialties,
        speaksLanguages: speaks,
        nativeLanguage,
        yearsExperience: years,
        isPublished: nextPublished,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setPublished(nextPublished);
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">프로필을 저장했습니다.</Alert> : null}

      <Field label="한 줄 소개" htmlFor="headline" hint="검색 결과에 가장 먼저 보입니다.">
        <Input
          id="headline"
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          maxLength={120}
          placeholder="예) 비즈니스 영어 · IELTS 8.5 · 10년 경력"
        />
      </Field>

      <Field label="자기소개" htmlFor="intro">
        <Textarea
          id="intro"
          rows={6}
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
          maxLength={4000}
          placeholder="어떤 학생에게 어떤 방식으로 도움을 주는지 적어 주세요."
        />
      </Field>

      <TagInput
        label="전문 분야"
        hint="최대 10개"
        values={specialties}
        onChange={setSpecialties}
        suggestions={SUGGESTED}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="모국어" htmlFor="native">
          <Input id="native" value={nativeLanguage} onChange={(e) => setNativeLanguage(e.target.value)} />
        </Field>
        <Field label="경력 (년)" htmlFor="years">
          <Input
            id="years"
            type="number"
            min={0}
            max={70}
            value={years}
            onChange={(e) => setYears(e.target.value)}
          />
        </Field>
      </div>

      <TagInput label="구사 가능 언어" values={speaks} onChange={setSpeaks} />

      <Field label="소개 영상 URL" htmlFor="video" hint="YouTube 등 (선택)">
        <Input
          id="video"
          type="url"
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://youtube.com/watch?v=..."
        />
      </Field>

      <div className="flex flex-wrap items-center gap-3 rounded-xl surface-muted p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            프로필 공개 {published ? "· 공개 중" : "· 비공개"}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {incomplete
              ? "한 줄 소개, 자기소개, 전문 분야를 채워야 공개할 수 있습니다."
              : "공개하면 학생이 검색해서 수업을 신청할 수 있습니다."}
          </p>
        </div>
        <Button
          variant={published ? "secondary" : "primary"}
          disabled={pending || (!published && incomplete)}
          onClick={() => save(!published)}
        >
          {published ? "비공개로 전환" : "프로필 공개하기"}
        </Button>
      </div>

      <Button onClick={() => save()} disabled={pending} size="lg">
        {pending ? "저장 중…" : "프로필 저장"}
      </Button>
    </div>
  );
}
