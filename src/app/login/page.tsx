import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { SignInForm } from "@/components/AuthForms";
import { Card, CardBody, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "로그인" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <Link
        href="/"
        className="mb-8 text-center text-xl font-black tracking-tight text-brand-700 dark:text-brand-300"
      >
        Tutory
      </Link>
      <Card>
        <CardBody className="p-6 sm:p-8">
          <h1 className="mb-6 text-xl font-bold">로그인</h1>
          <Suspense fallback={<Spinner />}>
            <SignInForm />
          </Suspense>
        </CardBody>
      </Card>
    </main>
  );
}
