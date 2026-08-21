"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSummaryFeedbackAction } from "@/app/actions/feedback";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { RUBRIC_KEYS } from "@/lib/domain";
import { cn } from "@/lib/cn";

const RUBRIC_LABELS: Record<(typeof RUBRIC_KEYS)[number], string> = {
  pronunciation: "발음",
  fluency: "유창성",
  grammar: "문법",
  vocabulary: "어휘",
};

export interface SummaryDraft {
  body: string;
  pronunciation?: number;
  fluency?: number;
  grammar?: number;
  vocabulary?: number;
  homework?: string;
  newVocabulary?: string[];
}

export function SummaryForm({
  lessonId,
  initial,
}: {
  lessonId: string;
  initial?: SummaryDraft | null;
}) {
  const router = useRouter();
  const [body, setBody] = useState(initial?.body ?? "");
  const [scores, setScores] = useState<Record<string, number | undefined>>({
    pronunciation: initial?.pronunciation,
    fluency: initial?.fluency,
    grammar: initial?.grammar,
    vocabulary: initial?.vocabulary,
  });
  const [homework, setHomework] = useState(initial?.homework ?? "");
  const [vocab, setVocab] = useState((initial?.newVocabulary ?? []).join(", "));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  function save() {
    setError(null);
    setSaved(false);
    start(async () => {
      const result = await saveSummaryFeedbackAction({
        lessonId,
        body,
        pronunciation: scores.pronunciation,
        fluency: scores.fluency,
        grammar: scores.grammar,
        vocabulary: scores.vocabulary,
        homework: homework || undefined,
        newVocabulary: vocab
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean)
          .slice(0, 30),
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">총평을 저장했습니다.</Alert> : null}

      <Field label="총평" htmlFor="summary-body">
        <Textarea
          id="summary-body"
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="오늘 수업에서 잘한 점과 다음에 집중할 점을 적어 주세요."
        />
      </Field>

      <div>
        <p className="mb-2 text-sm font-medium">영역별 평가</p>
        <div className="space-y-2">
          {RUBRIC_KEYS.map((key) => (
            <div key={key} className="flex items-center gap-3">
              <span className="w-16 text-sm text-muted">{RUBRIC_LABELS[key]}</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={`${RUBRIC_LABELS[key]} ${value}점`}
                    onClick={() =>
                      setScores((prev) => ({
                        ...prev,
                        [key]: prev[key] === value ? undefined : value,
                      }))
                    }
                    className={cn(
                      "h-8 w-8 rounded-lg border text-sm font-semibold transition-colors",
                      scores[key] === value
                        ? "border-brand-600 bg-brand-600 text-white"
                        : "border-app surface hover:surface-muted",
                    )}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Field label="숙제" htmlFor="homework">
        <Textarea
          id="homework"
          rows={2}
          value={homework}
          onChange={(e) => setHomework(e.target.value)}
          placeholder="예) 오늘 배운 표현으로 문장 5개 만들어 오기"
        />
      </Field>

      <Field label="오늘의 단어" htmlFor="vocab" hint="쉼표로 구분해 입력하세요.">
        <Input
          id="vocab"
          value={vocab}
          onChange={(e) => setVocab(e.target.value)}
          placeholder="procurement, stakeholder, deliverable"
        />
      </Field>

      <Button onClick={save} disabled={pending || !body.trim()}>
        {pending ? "저장 중…" : initial ? "총평 수정" : "총평 저장"}
      </Button>
    </div>
  );
}
