"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";
import type { Tables } from "@/lib/supabase/database.types";
import {
  LESSON_MAX_MINUTES,
  LESSON_MIN_MINUTES,
  LESSON_STEP_MINUTES,
  MAX_SESSIONS_PER_WEEK,
  MAX_WEEKS,
} from "@/lib/domain";

const slotSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startMinute: z
    .number()
    .int()
    .min(0)
    .max(1439)
    .refine((v) => v % LESSON_STEP_MINUTES === 0, "시작 시각은 30분 단위여야 합니다."),
});

const bookingSchema = z.object({
  teacherId: z.string().uuid(),
  durationMinutes: z
    .number()
    .int()
    .min(LESSON_MIN_MINUTES)
    .max(LESSON_MAX_MINUTES)
    .refine((v) => v % LESSON_STEP_MINUTES === 0, "수업 시간은 30분 단위여야 합니다."),
  weeks: z.number().int().min(1).max(MAX_WEEKS),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "시작일을 선택해 주세요."),
  slots: z.array(slotSchema).min(1, "수업 시간을 최소 1개 선택해 주세요.").max(MAX_SESSIONS_PER_WEEK),
  note: z.string().trim().max(1000).optional(),
});

export type BookingInput = z.input<typeof bookingSchema>;

export async function submitBookingAction(
  input: BookingInput,
): Promise<ActionResult<Tables<"booking_requests">>> {
  const parsed = bookingSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_booking_request", {
    p_teacher_id: parsed.data.teacherId,
    p_duration_minutes: parsed.data.durationMinutes,
    p_weeks: parsed.data.weeks,
    p_start_date: parsed.data.startDate,
    p_slots: parsed.data.slots,
    p_note: parsed.data.note || undefined,
  });

  if (error) return fromPostgrestError(error);

  revalidatePath("/lessons");
  revalidatePath("/wallet");
  revalidatePath(`/teachers/${parsed.data.teacherId}`);
  return ok(data);
}

export async function respondToBookingAction(
  requestId: string,
  accept: boolean,
  note?: string,
): Promise<ActionResult<Tables<"booking_requests">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_booking_request", {
    p_request_id: requestId,
    p_accept: accept,
    p_note: note?.trim() || undefined,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/teacher/requests");
  revalidatePath("/teacher/schedule");
  return ok(data);
}

export async function withdrawBookingAction(
  requestId: string,
): Promise<ActionResult<Tables<"booking_requests">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("withdraw_booking_request", {
    p_request_id: requestId,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/lessons");
  revalidatePath("/wallet");
  return ok(data);
}

export async function followTeacherAction(teacherId: string, follow: boolean): Promise<ActionResult<undefined>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { error } = follow
    ? await supabase.from("student_teachers").insert({ student_id: user.id, teacher_id: teacherId })
    : await supabase
        .from("student_teachers")
        .delete()
        .eq("student_id", user.id)
        .eq("teacher_id", teacherId);

  // Following twice is not an error worth surfacing.
  if (error && error.code !== "23505") return fromPostgrestError(error);

  revalidatePath("/teachers");
  revalidatePath(`/teachers/${teacherId}`);
  return ok(undefined);
}

const counterSchema = bookingSchema.omit({ teacherId: true }).extend({
  requestId: z.string().uuid(),
});

/** The teacher proposes a different schedule instead of declining outright. */
export async function counterBookingAction(
  input: z.input<typeof counterSchema>,
): Promise<ActionResult<Tables<"booking_requests">>> {
  const parsed = counterSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("counter_booking_request", {
    p_request_id: parsed.data.requestId,
    p_duration_minutes: parsed.data.durationMinutes,
    p_weeks: parsed.data.weeks,
    p_start_date: parsed.data.startDate,
    p_slots: parsed.data.slots,
    p_note: parsed.data.note || undefined,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/teacher/requests");
  return ok(data);
}

/** The student answers the teacher's alternative. */
export async function respondToCounterAction(
  requestId: string,
  accept: boolean,
  note?: string,
): Promise<ActionResult<Tables<"booking_requests">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_counter_offer", {
    p_request_id: requestId,
    p_accept: accept,
    p_note: note?.trim() || undefined,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/lessons");
  revalidatePath("/wallet");
  return ok(data);
}
