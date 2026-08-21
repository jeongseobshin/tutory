import type { Enums } from "@/lib/supabase/database.types";

export type PaymentMethod = Enums<"payment_method">;

export interface CheckoutRequest {
  orderId: string;
  /** Human-readable order number shown on the PG's page. */
  orderNumber: string;
  amountKrw: number;
  method: PaymentMethod;
  customerName: string;
  customerEmail: string | null;
  productName: string;
  successUrl: string;
  failUrl: string;
}

export type CheckoutInstruction =
  /** Send the browser to the provider's hosted page. */
  | { type: "redirect"; url: string }
  /**
   * Load the provider's JS SDK and call it with these parameters. The client
   * component in src/components/wallet decides how to invoke it.
   */
  | { type: "sdk"; provider: string; clientKey: string; params: Record<string, unknown> }
  /** No provider involved — the server settled it immediately (mock only). */
  | { type: "settled" };

export interface ConfirmRequest {
  orderId: string;
  amountKrw: number;
  /** Whatever the provider handed back on return (paymentKey, pg_token, …). */
  providerParams: Record<string, string>;
}

export interface ConfirmResult {
  providerPaymentKey: string;
  receiptUrl: string | null;
  raw: unknown;
}

/**
 * What a Korean PG has to provide for Tutory to sell lesson time through it.
 *
 * Only `mock` is implemented. The rest deliberately throw
 * PROVIDER_NOT_CONFIGURED so that wiring one up is a matter of filling in
 * three methods and adding keys — the checkout flow, the order table, the
 * idempotency guard and the wallet credit are already in place and tested.
 */
export interface PaymentProvider {
  readonly id: string;
  readonly displayName: string;
  readonly supportedMethods: readonly PaymentMethod[];
  /** False until real keys are configured; the UI greys the option out. */
  isConfigured(): boolean;
  createCheckout(request: CheckoutRequest): Promise<CheckoutInstruction>;
  confirm(request: ConfirmRequest): Promise<ConfirmResult>;
  cancel(providerPaymentKey: string, reason: string): Promise<void>;
  /** Verifies a webhook signature and returns the order it refers to. */
  parseWebhook(headers: Headers, body: string): Promise<{ orderId: string; status: "paid" | "failed" | "canceled" }>;
}

export class ProviderNotConfiguredError extends Error {
  constructor(providerId: string) {
    super(
      `PROVIDER_NOT_CONFIGURED: ${providerId} 결제가 아직 연동되지 않았습니다. ` +
        `계약 후 발급받은 키를 .env 에 입력하고 src/lib/payments/${providerId}.ts 를 완성해 주세요.`,
    );
    this.name = "ProviderNotConfiguredError";
  }
}
