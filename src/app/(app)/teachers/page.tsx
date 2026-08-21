import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Avatar, Badge, Card, CardBody, EmptyState, Input, LinkButton } from "@/components/ui";
import { PRICE_KRW_PER_HOUR, formatKrw } from "@/lib/domain";

export const metadata: Metadata = { title: "선생님 찾기" };
export const dynamic = "force-dynamic";

interface TeacherCardData {
  id: string;
  headline: string;
  intro: string;
  specialties: string[];
  native_language: string;
  years_experience: number;
  rating_avg: number;
  rating_count: number;
  lessons_taught: number;
  full_name: string;
  avatar_url: string | null;
  country: string | null;
}

function TeacherCard({ teacher, followed }: { teacher: TeacherCardData; followed: boolean }) {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardBody className="flex gap-4">
        <Avatar name={teacher.full_name} src={teacher.avatar_url} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/teachers/${teacher.id}`} className="block">
                <h3 className="truncate font-bold hover:underline">{teacher.full_name}</h3>
              </Link>
              <p className="truncate text-sm text-muted">{teacher.headline || "영어 튜터"}</p>
            </div>
            {followed ? <Badge tone="brand">내 선생님</Badge> : null}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {teacher.rating_count > 0 ? (
              <span className="font-semibold text-[var(--text)]">
                ⭐ {teacher.rating_avg.toFixed(1)}
                <span className="ml-1 font-normal text-muted">({teacher.rating_count})</span>
              </span>
            ) : (
              <span>신규 선생님</span>
            )}
            <span>수업 {teacher.lessons_taught}회</span>
            <span>경력 {teacher.years_experience}년</span>
            {teacher.country ? <span>{teacher.country}</span> : null}
          </div>

          {teacher.specialties.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {teacher.specialties.slice(0, 4).map((s) => (
                <Badge key={s}>{s}</Badge>
              ))}
            </div>
          ) : null}

          <p className="mt-2 line-clamp-2 text-sm text-muted">{teacher.intro}</p>

          <div className="mt-3">
            <LinkButton href={`/teachers/${teacher.id}`} size="sm">
              프로필 보기
            </LinkButton>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

export default async function TeachersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; specialty?: string }>;
}) {
  const { q, specialty } = await searchParams;
  const viewer = await requireRole("student", "master");
  const supabase = await createClient();

  let query = supabase
    .from("teacher_profiles")
    .select(
      "id, headline, intro, specialties, native_language, years_experience, rating_avg, rating_count, lessons_taught, profiles!teacher_profiles_id_fkey(full_name, avatar_url, country)",
    )
    .eq("is_published", true)
    .order("rating_avg", { ascending: false })
    .order("lessons_taught", { ascending: false })
    .limit(60);

  if (specialty) query = query.contains("specialties", [specialty]);

  const [{ data: rows }, { data: followed }] = await Promise.all([
    query,
    supabase.from("student_teachers").select("teacher_id").eq("student_id", viewer.id),
  ]);

  const followedIds = new Set((followed ?? []).map((r) => r.teacher_id));

  const teachers: TeacherCardData[] = (rows ?? [])
    .map((row) => {
      const profile = row.profiles as unknown as {
        full_name: string;
        avatar_url: string | null;
        country: string | null;
      } | null;
      return {
        id: row.id,
        headline: row.headline,
        intro: row.intro,
        specialties: row.specialties,
        native_language: row.native_language,
        years_experience: row.years_experience,
        rating_avg: Number(row.rating_avg),
        rating_count: row.rating_count,
        lessons_taught: row.lessons_taught,
        full_name: profile?.full_name ?? "이름 없음",
        avatar_url: profile?.avatar_url ?? null,
        country: profile?.country ?? null,
      };
    })
    .filter((t) => {
      if (!q) return true;
      const needle = q.toLowerCase();
      return (
        t.full_name.toLowerCase().includes(needle) ||
        t.headline.toLowerCase().includes(needle) ||
        t.intro.toLowerCase().includes(needle) ||
        t.specialties.some((s) => s.toLowerCase().includes(needle))
      );
    });

  const mine = teachers.filter((t) => followedIds.has(t.id));
  const others = teachers.filter((t) => !followedIds.has(t.id));
  const allSpecialties = [...new Set(teachers.flatMap((t) => t.specialties))].slice(0, 12);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold">선생님 찾기</h1>
        <p className="mt-1 text-muted">
          마음에 드는 선생님을 여러 명 등록해 두고, 원하는 시간에 수업을 신청하세요. 수업시간은 1시간{" "}
          {formatKrw(PRICE_KRW_PER_HOUR)}입니다.
        </p>
      </header>

      <form className="flex flex-wrap items-center gap-2">
        <Input
          name="q"
          defaultValue={q ?? ""}
          placeholder="이름, 전문 분야로 검색"
          className="max-w-xs"
        />
        {specialty ? <input type="hidden" name="specialty" value={specialty} /> : null}
        <button
          type="submit"
          className="h-10 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white"
        >
          검색
        </button>
      </form>

      {allSpecialties.length > 0 ? (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          <Link
            href="/teachers"
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
              specialty ? "border-app surface" : "border-brand-600 bg-brand-600 text-white"
            }`}
          >
            전체
          </Link>
          {allSpecialties.map((s) => (
            <Link
              key={s}
              href={`/teachers?specialty=${encodeURIComponent(s)}`}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                specialty === s ? "border-brand-600 bg-brand-600 text-white" : "border-app surface"
              }`}
            >
              {s}
            </Link>
          ))}
        </div>
      ) : null}

      {mine.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">내 선생님</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {mine.map((t) => (
              <TeacherCard key={t.id} teacher={t} followed />
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        {mine.length > 0 ? <h2 className="text-lg font-bold">더 둘러보기</h2> : null}
        {others.length === 0 && mine.length === 0 ? (
          <Card>
            <EmptyState
              icon="🔍"
              title="조건에 맞는 선생님이 없습니다"
              description="검색어나 필터를 바꿔 보세요."
            />
          </Card>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {others.map((t) => (
              <TeacherCard key={t.id} teacher={t} followed={false} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
