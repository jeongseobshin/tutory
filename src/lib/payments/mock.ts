import type {
  CheckoutInstruction,
  CheckoutRequest,
  ConfirmRequest,
  ConfirmResult,
  PaymentProvider,
} from "./types";

/**
 * Settles instantly without contacting anyone. This is what runs until a real
 * PG contract exists, and it is what the tests and the local demo use.
 *
 * It goes through exactly the same order → confirm → credit path as a real
 * provider, so swapping in a live adapter changes nothing else.
 */
export const mockProvider: PaymentProvider = {
  id: "mock",
  displayName: "테스트 결제",
  supportedMethods: ["mock", "card", "bank_transfer", "naverpay", "kakaopay", "tosspay"],

  isConfigured() {
    return true;
  },

  async createCheckout(request: CheckoutRequest): Promise<CheckoutInstruction> {
    void request;
    return { type: "settled" };
  },

  async confirm(request: ConfirmRequest): Promise<ConfirmResult> {
    return {
      providerPaymentKey: `mock_${request.orderId}`,
      receiptUrl: null,
      raw: { provider: "mock", confirmedAt: new Date().toISOString(), amount: request.amountKrw },
    };
  },

  async cancel() {
    // Nothing to undo.
  },

  async parseWebhook() {
    throw new Error("mock provider does not receive webhooks");
  },
};
