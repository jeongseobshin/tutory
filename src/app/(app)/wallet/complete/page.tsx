import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { confirmTopupAction } from "@/app/actions/payment";
import { Alert, Card, CardBody, LinkButton } from "@/components/ui";
import { formatMinutes } from "@/lib/domain";

export const metadata: Metadata = { title: "결제 확인" };
export const dynamic = "force-dynamic";

/**
 * Where the payment gateway sends the browser after a successful payment.
 * The query string carries whatever the provider returns (paymentKey, pg_token,
 * …); everything is handed to the provider adapter to verify.
 */
export default async function PaymentCompletePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("student");
  const params = await searchParams;
  const orderId = typeof params.orderId === "string" ? params.orderId : null;
  if (!orderId) redirect("/wallet");

  const providerParams: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && key !== "orderId") providerParams[key] = value;
  }

  const result = await confirmTopupAction(orderId, providerParams);

  return (
    <div className="mx-auto max-w-md py-12">
      <Card>
        <CardBody className="space-y-4 text-center">
          <p className="text-4xl" aria-hidden>
            {result.ok ? "✅" : "⚠️"}
          </p>
          <h1 className="text-xl font-bold">
            {result.ok ? "충전이 완료되었습니다" : "결제를 확인하지 못했습니다"}
          </h1>
          {result.ok ? (
            <p className="text-muted">{formatMinutes(result.data.minutes)}이 추가되었습니다.</p>
          ) : (
            <Alert tone="error">{result.message}</Alert>
          )}
          <div className="flex justify-center gap-2">
            <LinkButton href="/wallet" variant="secondary">
              결제 내역
            </LinkButton>
            <LinkButton href="/teachers">수업 신청하러 가기</LinkButton>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
