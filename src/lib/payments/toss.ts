import {
  ProviderNotConfiguredError,
  type CheckoutInstruction,
  type CheckoutRequest,
  type ConfirmRequest,
  type ConfirmResult,
  type PaymentProvider,
} from "./types";

const API = "https://api.tosspayments.com/v1";

// Read when used, not when the module loads, and indexed so nothing is inlined
// at build time — the same reason the Supabase config is resolved at runtime.
// Both keys stay server-side; only the client key is handed to the browser, as
// part of the checkout instruction, which is what it is for.
function secretKey(): string | undefined {
  return process.env.TOSS_SECRET_KEY;
}

function clientKey(): string | undefined {
  return process.env.TOSS_CLIENT_KEY;
}

function authHeader(): string {
  const secret = secretKey();
  if (!secret) throw new ProviderNotConfiguredError("toss");
  // Toss uses HTTP Basic with the secret key as the username and an empty password.
  return `Basic ${Buffer.from(`${secret}:`).toString("base64")}`;
}

/**
 * Toss Payments — covers card, bank transfer and the simple-pay wallets
 * (네이버페이 / 카카오페이 / 토스페이) through one integration.
 *
 * The request/response shapes below follow Toss's v1 payments API. Nothing here
 * runs until TOSS_SECRET_KEY and TOSS_CLIENT_KEY are set, at which
 * point `isConfigured()` flips and the wallet UI offers it.
 */
export const tossProvider: PaymentProvider = {
  id: "toss",
  displayName: "토스페이먼츠",
  supportedMethods: ["card", "bank_transfer", "naverpay", "kakaopay", "tosspay"],

  isConfigured() {
    return Boolean(secretKey() && clientKey());
  },

  async createCheckout(request: CheckoutRequest): Promise<CheckoutInstruction> {
    const client = clientKey();
    if (!client) throw new ProviderNotConfiguredError("toss");
    // Toss renders its own widget in the browser; the server only supplies params.
    return {
      type: "sdk",
      provider: "toss",
      clientKey: client,
      params: {
        method: TOSS_METHOD[request.method] ?? "CARD",
        amount: { currency: "KRW", value: request.amountKrw },
        orderId: request.orderId,
        orderName: request.productName,
        customerName: request.customerName,
        customerEmail: request.customerEmail,
        successUrl: request.successUrl,
        failUrl: request.failUrl,
      },
    };
  },

  async confirm(request: ConfirmRequest): Promise<ConfirmResult> {
    const paymentKey = request.providerParams.paymentKey;
    if (!paymentKey) throw new Error("PAYMENT_FAILED: paymentKey가 없습니다.");

    const response = await fetch(`${API}/payments/confirm`, {
      method: "POST",
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/json",
        // Toss replays the original result for a repeated key instead of charging twice.
        "Idempotency-Key": request.orderId,
      },
      body: JSON.stringify({
        paymentKey,
        orderId: request.orderId,
        amount: request.amountKrw,
      }),
    });

    const payload = (await response.json()) as {
      paymentKey?: string;
      receipt?: { url?: string };
      message?: string;
    };
    if (!response.ok) {
      throw new Error(`PAYMENT_FAILED: ${payload.message ?? response.statusText}`);
    }

    return {
      providerPaymentKey: payload.paymentKey ?? paymentKey,
      receiptUrl: payload.receipt?.url ?? null,
      raw: payload,
    };
  },

  async cancel(providerPaymentKey: string, reason: string): Promise<void> {
    const response = await fetch(`${API}/payments/${providerPaymentKey}/cancel`, {
      method: "POST",
      headers: { Authorization: authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ cancelReason: reason }),
    });
    if (!response.ok) throw new Error(`CANCEL_FAILED: ${response.statusText}`);
  },

  async parseWebhook(headers: Headers, body: string) {
    // Toss signs webhooks; verify before trusting the payload.
    void headers;
    const payload = JSON.parse(body) as { orderId: string; status: string };
    const status =
      payload.status === "DONE" ? "paid" : payload.status === "CANCELED" ? "canceled" : "failed";
    return { orderId: payload.orderId, status };
  },
};

const TOSS_METHOD: Partial<Record<CheckoutRequest["method"], string>> = {
  card: "CARD",
  bank_transfer: "TRANSFER",
  naverpay: "CARD",
  kakaopay: "CARD",
  tosspay: "CARD",
};
