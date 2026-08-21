import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { SignUpForm } from "@/components/AuthForms";
import { Card, CardBody, Spinner } from "@/components/ui";

export const metadata: Metadata = { title: "회원가입" };

export default function SignUpPage() {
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
          <h1 className="mb-6 text-xl font-bold">계정 만들기</h1>
          <Suspense fallback={<Spinner />}>
            <SignUpForm />
          </Suspense>
        </CardBody>
      </Card>
    </main>
  );
}
