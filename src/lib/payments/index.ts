import { mockProvider } from "./mock";
import { tossProvider } from "./toss";
import type { PaymentMethod, PaymentProvider } from "./types";

export * from "./types";

const PROVIDERS: Record<string, PaymentProvider> = {
  mock: mockProvider,
  toss: tossProvider,
};

/**
 * The provider the app is currently selling through. Defaults to `mock`, which
 * settles instantly so the whole credit flow is usable before any PG contract
 * exists. Switch with PAYMENT_PROVIDER once keys are in place.
 */
export function activeProvider(): PaymentProvider {
  const id = process.env.PAYMENT_PROVIDER ?? "mock";
  const provider = PROVIDERS[id];
  if (!provider) {
    throw new Error(
      `PROVIDER_NOT_CONFIGURED: 알 수 없는 결제사 "${id}". 사용 가능: ${Object.keys(PROVIDERS).join(", ")}`,
    );
  }
  return provider;
}

export function providerById(id: string): PaymentProvider | null {
  return PROVIDERS[id] ?? null;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "신용·체크카드",
  bank_transfer: "계좌이체",
  naverpay: "네이버페이",
  kakaopay: "카카오페이",
  tosspay: "토스페이",
  mock: "테스트 결제",
};

/** Methods to show in the wallet, in the order Korean users expect them. */
export function availableMethods(): { method: PaymentMethod; label: string; enabled: boolean }[] {
  const provider = activeProvider();
  const order: PaymentMethod[] = ["card", "bank_transfer", "naverpay", "kakaopay", "tosspay"];
  const methods = order.map((method) => ({
    method,
    label: PAYMENT_METHOD_LABELS[method],
    enabled: provider.supportedMethods.includes(method) && provider.isConfigured(),
  }));
  if (provider.id === "mock") {
    methods.unshift({ method: "mock", label: PAYMENT_METHOD_LABELS.mock, enabled: true });
  }
  return methods;
}

export function isMockMode(): boolean {
  return activeProvider().id === "mock";
}
