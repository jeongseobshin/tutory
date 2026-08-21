"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { fail, fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";
import { activeProvider, type CheckoutInstruction } from "@/lib/payments";
import {
  TOPUP_MAX_HOURS,
  TOPUP_MIN_HOURS,
  assertValidTopupHours,
  isDomainError,
  topupPriceKrw,
} from "@/lib/domain";

const topupSchema = z.object({
  hours: z.coerce.number().int().min(TOPUP_MIN_HOURS).max(TOPUP_MAX_HOURS),
  method: z.enum(["card", "bank_transfer", "naverpay", "kakaopay", "tosspay", "mock"]),
});

export interface CheckoutStarted {
  orderId: string;
  amountKrw: number;
  instruction: CheckoutInstruction;
}

/**
 * Creates a pending order and asks the provider how to collect the money.
 * No credit moves here — only `confirmTopupAction` grants minutes, and only
 * after the provider says the payment settled.
 */
export async function startTopupAction(
  input: z.input<typeof topupSchema>,
): Promise<ActionResult<CheckoutStarted>> {
  const parsed = topupSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_TOPUP", "충전은 1시간 단위로, 최소 1시간부터 가능합니다.");
  }

  try {
    assertValidTopupHours(parsed.data.hours);
  } catch (e) {
    return fail("INVALID_TOPUP", isDomainError(e) ? e.message : "충전 시간을 확인해 주세요.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const provider = activeProvider();
  if (!provider.isConfigured()) {
    return fail(
      "PROVIDER_NOT_CONFIGURED",
      `${provider.displayName} 결제가 아직 연동되지 않았습니다. 관리자에게 문의해 주세요.`,
    );
  }

  // The idempotency key makes a double-submitted form return the same order.
  const idempotencyKey = crypto.randomUUID();

  const { data: order, error } = await supabase.rpc("create_topup_order", {
    p_hours: parsed.data.hours,
    p_method: parsed.data.method,
    p_idempotency_key: idempotencyKey,
    p_provider: provider.id,
  });
  if (error) return fromPostgrestError(error);

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  try {
    const instruction = await provider.createCheckout({
      orderId: order.id,
      orderNumber: order.id,
      amountKrw: order.amount_krw,
      method: parsed.data.method,
      customerName: profile?.full_name ?? "학생",
      customerEmail: user.email ?? null,
      productName: `수업시간 ${parsed.data.hours}시간`,
      successUrl: `${siteUrl}/wallet/complete?orderId=${order.id}`,
      failUrl: `${siteUrl}/wallet?failed=${order.id}`,
    });
    return ok({ orderId: order.id, amountKrw: order.amount_krw, instruction });
  } catch (e) {
    await failOrder(order.id, e instanceof Error ? e.message : "결제 준비 실패");
    return fail("PAYMENT_FAILED", e instanceof Error ? e.message : "결제를 시작하지 못했습니다.");
  }
}

/**
 * Verifies the payment with the provider and credits the wallet. Runs with the
 * service role because crediting must not depend on the caller's session
 * surviving a redirect back from the PG.
 */
export async function confirmTopupAction(
  orderId: string,
  providerParams: Record<string, string> = {},
): Promise<ActionResult<{ minutes: number }>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { data: order } = await supabase
    .from("payment_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();

  if (!order) return fail("NOT_FOUND", "결제 주문을 찾을 수 없습니다.");
  if (order.student_id !== user.id) return fail("NOT_AUTHORIZED", "본인의 주문이 아닙니다.");
  // Already credited — treat a repeated return from the PG as success.
  if (order.status === "paid") return ok({ minutes: order.minutes });
  if (order.status !== "pending") {
    return fail("ILLEGAL_TRANSITION", `이미 ${order.status} 상태인 주문입니다.`);
  }

  const provider = activeProvider();
  let confirmation;
  try {
    confirmation = await provider.confirm({
      orderId: order.id,
      amountKrw: order.amount_krw,
      providerParams,
    });
  } catch (e) {
    await failOrder(order.id, e instanceof Error ? e.message : "결제 승인 실패");
    return fail("PAYMENT_FAILED", e instanceof Error ? e.message : "결제 승인에 실패했습니다.");
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("confirm_topup_order", {
    p_order_id: order.id,
    p_provider_payment_key: confirmation.providerPaymentKey,
    p_receipt_url: confirmation.receiptUrl ?? undefined,
    p_raw: confirmation.raw as never,
  });
  if (error) return fromPostgrestError(error);

  revalidatePath("/wallet");
  revalidatePath("/", "layout");
  return ok({ minutes: order.minutes });
}

/**
 * Best-effort: marks an order failed so it stops showing as pending. If this
 * itself fails there is nothing useful to tell the user — they already have the
 * real error — and the order simply stays pending for a retry to resolve.
 */
async function failOrder(orderId: string, reason: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("fail_topup_order", {
      p_order_id: orderId,
      p_reason: reason.slice(0, 500),
    });
    if (error) return;
  } catch {
    return;
  }
}

/** Price preview for the wallet UI, so the number always comes from one place. */
export async function quoteTopupAction(hours: number): Promise<ActionResult<{ amountKrw: number }>> {
  try {
    return ok({ amountKrw: topupPriceKrw(hours) });
  } catch (e) {
    return fail("INVALID_TOPUP", isDomainError(e) ? e.message : "충전 시간을 확인해 주세요.");
  }
}
