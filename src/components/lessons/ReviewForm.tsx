"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitReviewAction } from "@/app/actions/lesson";
import { Alert, Button, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

export function ReviewForm({
  lessonId,
  teacherId,
  initialRating,
  initialComment,
}: {
  lessonId: string;
  teacherId: string;
  initialRating?: number;
  initialComment?: string | null;
}) {
  const router = useRouter();
  const [rating, setRating] = useState(initialRating ?? 0);
  const [comment, setComment] = useState(initialComment ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">후기를 남겼습니다. 감사합니다!</Alert> : null}

      <div className="flex gap-1" role="radiogroup" aria-label="별점">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value}점`}
            onClick={() => setRating(value)}
            className={cn("text-2xl transition-transform hover:scale-110", rating >= value ? "" : "opacity-30")}
          >
            ⭐
          </button>
        ))}
      </div>

      <Textarea
        rows={3}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="수업은 어떠셨나요? (선택)"
      />

      <Button
        size="sm"
        disabled={pending || rating === 0}
        onClick={() => {
          setError(null);
          setSaved(false);
          start(async () => {
            const result = await submitReviewAction(lessonId, teacherId, rating, comment);
            if (!result.ok) {
              setError(result.message);
              return;
            }
            setSaved(true);
            router.refresh();
          });
        }}
      >
        {pending ? "저장 중…" : initialRating ? "후기 수정" : "후기 남기기"}
      </Button>
    </div>
  );
}
