"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { followTeacherAction } from "@/app/actions/booking";
import { Button } from "@/components/ui";

export function FollowButton({ teacherId, following }: { teacherId: string; following: boolean }) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useState(following);
  const [pending, start] = useTransition();

  return (
    <Button
      variant={optimistic ? "secondary" : "subtle"}
      size="sm"
      disabled={pending}
      onClick={() => {
        const next = !optimistic;
        setOptimistic(next);
        start(async () => {
          const result = await followTeacherAction(teacherId, next);
          if (!result.ok) setOptimistic(!next);
          router.refresh();
        });
      }}
    >
      {optimistic ? "✓ 내 선생님" : "+ 내 선생님으로 추가"}
    </Button>
  );
}
