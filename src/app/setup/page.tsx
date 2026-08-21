import type { Metadata } from "next";
import { Card, CardBody } from "@/components/ui";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "설정 필요" };
// Reads the runtime config, so it must be rendered per request.
export const dynamic = "force-dynamic";

const STEPS = [
  ["Supabase 프로젝트를 만듭니다.", "supabase.com 에서 새 프로젝트를 생성하세요."],
  [
    "마이그레이션을 적용합니다.",
    "supabase/migrations 의 SQL 파일을 순서대로 실행하거나 `supabase db push` 를 사용하세요.",
  ],
  [
    ".env.local 을 채웁니다.",
    ".env.example 을 복사해 SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY 를 입력하세요. " +
      "이 값들은 실행 시점에 읽히므로, 배포된 이미지에서는 다시 빌드하지 않고 바꿀 수 있습니다.",
  ],
  ["개발 서버를 다시 시작합니다.", "npm run dev"],
] as const;

export default function SetupPage() {
  if (isSupabaseConfigured()) redirect("/");

  return (
    <main className="mx-auto max-w-2xl px-5 py-16">
      <h1 className="text-2xl font-bold">Supabase 연결이 필요합니다</h1>
      <p className="mt-2 text-muted">
        아직 환경 변수가 설정되지 않아 앱을 실행할 수 없습니다. 아래 순서대로 설정해 주세요.
      </p>
      <Card className="mt-8">
        <CardBody>
          <ol className="space-y-5">
            {STEPS.map(([title, detail], index) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-sm text-muted">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>
    </main>
  );
}
