"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";
import type { Enums, Tables } from "@/lib/supabase/database.types";

const periodSchema = z
  .object({
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((v) => v.periodEnd > v.periodStart, "정산 종료일이 시작일보다 늦어야 합니다.");

export async function generatePayoutsAction(
  input: z.input<typeof periodSchema>,
): Promise<ActionResult<Tables<"payouts">[]>> {
  const parsed = periodSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_PERIOD", parsed.error.issues[0]?.message ?? "정산 기간을 확인해 주세요.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_payouts", {
    p_period_start: parsed.data.periodStart,
    p_period_end: parsed.data.periodEnd,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/master/payouts");
  revalidatePath("/master");
  return ok(data ?? []);
}

export async function setPayoutStatusAction(
  payoutId: string,
  status: Enums<"payout_status">,
): Promise<ActionResult<Tables<"payouts">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_payout_status", {
    p_payout_id: payoutId,
    p_status: status,
  });
  if (error) return fromPostgrestError(error);
  revalidatePath("/master/payouts");
  return ok(data);
}

export async function setTeacherRateAction(
  teacherId: string,
  ratePerHour: number,
): Promise<ActionResult<undefined>> {
  if (!Number.isInteger(ratePerHour) || ratePerHour < 0 || ratePerHour > 1_000_000) {
    return fail("INVALID_INPUT", "정산 단가는 0원 이상 1,000,000원 이하의 정수여야 합니다.");
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("teacher_profiles")
    .update({ payout_krw_per_hour: ratePerHour })
    .eq("id", teacherId);
  if (error) return fromPostgrestError(error);

  revalidatePath("/master/teachers");
  return ok(undefined);
}

export async function setTeacherPublishedAction(
  teacherId: string,
  published: boolean,
): Promise<ActionResult<undefined>> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("teacher_profiles")
    .update({ is_published: published })
    .eq("id", teacherId);
  if (error) return fromPostgrestError(error);
  revalidatePath("/master/teachers");
  revalidatePath("/teachers");
  return ok(undefined);
}

export async function adjustStudentCreditAction(
  studentId: string,
  deltaMinutes: number,
  memo: string,
): Promise<ActionResult<{ balanceMinutes: number }>> {
  if (!Number.isInteger(deltaMinutes) || deltaMinutes === 0 || deltaMinutes % 30 !== 0) {
    return fail("INVALID_INPUT", "조정은 30분 단위의 0이 아닌 값이어야 합니다.");
  }
  if (!memo.trim()) {
    return fail("INVALID_INPUT", "조정 사유를 입력해 주세요.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("adjust_student_credit", {
    p_student: studentId,
    p_delta_minutes: deltaMinutes,
    p_memo: memo.trim(),
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/master/students");
  return ok({ balanceMinutes: data.balance_minutes });
}
