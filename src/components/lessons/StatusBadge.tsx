import { Badge } from "@/components/ui";
import type { BookingRequestStatus, LessonStatus } from "@/lib/domain";

const LESSON_LABELS: Record<LessonStatus, { label: string; tone: "brand" | "neutral" | "amber" | "red" | "blue" }> = {
  scheduled: { label: "예정", tone: "blue" },
  live: { label: "진행 중", tone: "brand" },
  completed: { label: "완료", tone: "neutral" },
  canceled_by_student: { label: "학생 취소", tone: "red" },
  canceled_by_teacher: { label: "선생님 취소", tone: "red" },
  no_show: { label: "노쇼", tone: "amber" },
};

const REQUEST_LABELS: Record<BookingRequestStatus, { label: string; tone: "brand" | "neutral" | "amber" | "red" | "blue" }> = {
  pending: { label: "응답 대기", tone: "amber" },
  countered: { label: "대안 제안됨", tone: "blue" },
  accepted: { label: "수락됨", tone: "brand" },
  declined: { label: "거절됨", tone: "red" },
  withdrawn: { label: "철회됨", tone: "neutral" },
  expired: { label: "기한 만료", tone: "neutral" },
};

export function LessonStatusBadge({ status }: { status: LessonStatus }) {
  const { label, tone } = LESSON_LABELS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function RequestStatusBadge({ status }: { status: BookingRequestStatus }) {
  const { label, tone } = REQUEST_LABELS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
