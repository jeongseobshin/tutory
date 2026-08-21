export type Role = "student" | "teacher" | "master";

export type LessonStatus =
  | "scheduled"
  | "live"
  | "completed"
  | "canceled_by_student"
  | "canceled_by_teacher"
  | "no_show";

export type BookingRequestStatus =
  | "pending"
  | "countered"
  | "accepted"
  | "declined"
  | "withdrawn"
  | "expired";

export type LedgerReason =
  | "topup"
  | "booking_hold"
  | "hold_release"
  | "lesson_charge"
  | "cancel_refund"
  | "admin_adjustment";

export type PaymentStatus = "pending" | "paid" | "failed" | "canceled" | "refunded";

export type PaymentMethod =
  | "card"
  | "bank_transfer"
  | "naverpay"
  | "kakaopay"
  | "tosspay"
  | "mock";

export type PayoutStatus = "draft" | "approved" | "paid";

export type FeedbackKind = "live" | "summary";

export type MessageKind = "text" | "image" | "video" | "audio" | "file" | "system";

/** A single proposed occurrence inside a weekly plan. Times are minutes-from-midnight UTC. */
export interface SlotProposal {
  /** 0 = Sunday … 6 = Saturday, in UTC. */
  weekday: number;
  /** Minutes from UTC midnight, e.g. 570 = 09:30 UTC. */
  startMinute: number;
}

export interface WeeklyPlan {
  durationMinutes: number;
  weeks: number;
  slots: SlotProposal[];
  /** ISO date (UTC) of the first week's Sunday-or-later anchor. */
  startDate: string;
}

export interface Wallet {
  balanceMinutes: number;
  reservedMinutes: number;
}

export interface RubricScores {
  pronunciation: number;
  fluency: number;
  grammar: number;
  vocabulary: number;
}

export interface LessonOccurrence {
  startsAt: Date;
  durationMinutes: number;
}
