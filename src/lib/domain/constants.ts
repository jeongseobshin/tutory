/**
 * Business constants. Everything money-related is stored in whole KRW (no decimals)
 * and everything time-related is stored in whole minutes.
 */

/** Student-facing price: 30,000 KRW per hour. */
export const PRICE_KRW_PER_HOUR = 30_000;

/** Students top up in 1-hour blocks, minimum 1 hour. */
export const TOPUP_MIN_HOURS = 1;
export const TOPUP_HOUR_STEP = 1;
export const TOPUP_MAX_HOURS = 100;

/** Lessons start at 30 minutes and grow in 30-minute steps. */
export const LESSON_MIN_MINUTES = 30;
export const LESSON_STEP_MINUTES = 30;
export const LESSON_MAX_MINUTES = 240;

/** A weekly plan may repeat between 1 and 7 times per week. */
export const MIN_SESSIONS_PER_WEEK = 1;
export const MAX_SESSIONS_PER_WEEK = 7;

/** How many weeks forward a recurring booking may be proposed. */
export const MIN_WEEKS = 1;
export const MAX_WEEKS = 12;

/** Default share of the student price that goes to the teacher (master can override). */
export const DEFAULT_TEACHER_PAYOUT_KRW_PER_HOUR = 18_000;

/** Video room opens this many minutes before the scheduled start. */
export const ROOM_OPENS_BEFORE_MINUTES = 10;
/** ...and stays joinable this long after the scheduled end. */
export const ROOM_GRACE_AFTER_MINUTES = 15;

/** Free-cancellation window. Inside it, the student forfeits part of the credit. */
export const FREE_CANCEL_HOURS = 12;
/** Portion refunded when a student cancels inside the free-cancellation window. */
export const LATE_CANCEL_REFUND_RATE = 0.5;

/** A booking request expires if the teacher does not answer within this window. */
export const REQUEST_EXPIRY_HOURS = 48;

export const MINUTES_PER_HOUR = 60;
