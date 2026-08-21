import { redirect } from "next/navigation";
import { getViewer, homePathFor } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LinkButton } from "@/components/ui";
import { PRICE_KRW_PER_HOUR, formatKrw } from "@/lib/domain";

/**
 * Reads the runtime config, so it must be rendered per request. Without this
 * Next prerenders the "not configured" redirect at build time and every visit
 * bounces to /setup no matter what the running server is configured with.
 */
export const dynamic = "force-dynamic";

export default async function LandingPage() {
  if (!isSupabaseConfigured()) redirect("/setup");

  const viewer = await getViewer();
  if (viewer) redirect(homePathFor(viewer.profile.role));

  return (
    <div className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
      <header className="flex items-center justify-between">
        <span className="text-xl font-black tracking-tight text-brand-700 dark:text-brand-300">
          Tutory
        </span>
        <nav className="flex items-center gap-2">
          <LinkButton href="/login" variant="ghost" size="sm">
            로그인
          </LinkButton>
          <LinkButton href="/signup" size="sm">
            시작하기
          </LinkButton>
        </nav>
      </header>

      <main className="mt-16 sm:mt-24">
        <h1 className="max-w-2xl text-4xl font-black leading-tight tracking-tight sm:text-5xl">
          원하는 선생님과, 원하는 시간에.
          <br />
          <span className="text-brand-600 dark:text-brand-400">1:1 화상 영어 수업</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          여러 선생님을 골라 두고 원하는 스케줄을 제안하세요. 선생님이 수락하면 충전해 둔
          수업시간에서 자동으로 차감됩니다.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <LinkButton href="/signup?role=student" size="lg">
            학생으로 시작하기
          </LinkButton>
          <LinkButton href="/signup?role=teacher" size="lg" variant="secondary">
            선생님으로 지원하기
          </LinkButton>
        </div>

        <dl className="mt-20 grid gap-6 sm:grid-cols-3">
          {[
            {
              t: "선생님을 여러 명 담아두기",
              d: "전공·경력·평점으로 비교하고 마음에 드는 선생님을 모두 내 선생님으로 등록하세요.",
            },
            {
              t: "스케줄 제안 → 수락",
              d: "주 몇 회, 회당 30분부터 30분 단위로. 선생님이 수락하면 그때 차감됩니다.",
            },
            {
              t: "수업 후 복습",
              d: "수업 중 받은 교정과 총평, 숙제와 단어까지 선생님별로 모아 봅니다.",
            },
          ].map((item) => (
            <div key={item.t}>
              <dt className="font-semibold">{item.t}</dt>
              <dd className="mt-1.5 text-sm text-muted">{item.d}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-16 text-sm text-muted">
          수업시간은 1시간 {formatKrw(PRICE_KRW_PER_HOUR)}, 1시간 단위로 충전합니다.
        </p>
      </main>
    </div>
  );
}
