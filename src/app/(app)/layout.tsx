import { requireViewer } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/server";
import type { NextLesson } from "@/components/NextLessonBanner";
import { ROOM_GRACE_AFTER_MINUTES } from "@/lib/domain";

/**
 * Looks up the one lesson worth interrupting the page for: the next one that is
 * still joinable. The banner itself decides whether it is close enough to show.
 */
async function findNextLesson(userId: string, role: string): Promise<NextLesson | null> {
  if (role === "master") return null;
  const supabase = await createClient();
  const column = role === "teacher" ? "teacher_id" : "student_id";
  const counterpartColumn = role === "teacher" ? "student_id" : "teacher_id";

  const { data } = await supabase
    .from("lessons")
    .select("id, starts_at, duration_minutes, student_id, teacher_id")
    .eq(column, userId)
    .in("status", ["scheduled", "live"])
    // Still joinable: the grace window has not closed yet.
    .gte("starts_at", new Date(Date.now() - (240 + ROOM_GRACE_AFTER_MINUTES) * 60_000).toISOString())
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!data) return null;

  const counterpartId = data[counterpartColumn as "student_id" | "teacher_id"];
  const { data: counterpart } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", counterpartId)
    .maybeSingle();

  return {
    id: data.id,
    startsAt: data.starts_at,
    durationMinutes: data.duration_minutes,
    counterpartName: counterpart?.full_name ?? "상대방",
  };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const nextLesson = await findNextLesson(viewer.id, viewer.profile.role);

  return (
    <AppShell
      role={viewer.profile.role}
      name={viewer.profile.full_name}
      avatar={viewer.profile.avatar_url}
      balanceMinutes={
        viewer.wallet ? viewer.wallet.balance_minutes - viewer.wallet.reserved_minutes : null
      }
      userId={viewer.id}
      timezone={viewer.profile.timezone}
      nextLesson={nextLesson}
    >
      {children}
    </AppShell>
  );
}
