import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";
import type { Role } from "@/lib/domain";

export interface Viewer {
  id: string;
  email: string | null;
  profile: Tables<"profiles">;
  teacher: Tables<"teacher_profiles"> | null;
  wallet: Tables<"wallets"> | null;
}

/** Cached per request so a page and its layout share one round trip. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (!profile) return null;

  const [{ data: teacher }, { data: wallet }] = await Promise.all([
    profile.role === "teacher"
      ? supabase.from("teacher_profiles").select("*").eq("id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
    profile.role === "student"
      ? supabase.from("wallets").select("*").eq("student_id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return { id: user.id, email: user.email ?? null, profile, teacher, wallet };
});

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

export async function requireRole(...roles: Role[]): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!roles.includes(viewer.profile.role)) redirect("/dashboard");
  return viewer;
}

export function homePathFor(role: Role): string {
  switch (role) {
    case "teacher":
      return "/teacher/requests";
    case "master":
      return "/master";
    default:
      return "/teachers";
  }
}
