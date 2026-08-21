"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";

const profileSchema = z.object({
  headline: z.string().trim().max(120),
  intro: z.string().trim().max(4000),
  introVideoUrl: z
    .string()
    .trim()
    .url("올바른 URL을 입력해 주세요.")
    .optional()
    .or(z.literal("")),
  specialties: z.array(z.string().trim().min(1).max(30)).max(10),
  speaksLanguages: z.array(z.string().trim().min(1).max(30)).max(10),
  nativeLanguage: z.string().trim().min(1).max(40),
  yearsExperience: z.coerce.number().int().min(0).max(70),
  isPublished: z.boolean(),
});

export type TeacherProfileInput = Omit<z.input<typeof profileSchema>, "yearsExperience"> & {
  yearsExperience: number | string;
};

export async function updateTeacherProfileAction(
  input: TeacherProfileInput,
): Promise<ActionResult<undefined>> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { error } = await supabase
    .from("teacher_profiles")
    .update({
      headline: parsed.data.headline,
      intro: parsed.data.intro,
      intro_video_url: parsed.data.introVideoUrl || null,
      specialties: parsed.data.specialties,
      speaks_languages: parsed.data.speaksLanguages,
      native_language: parsed.data.nativeLanguage,
      years_experience: parsed.data.yearsExperience,
      is_published: parsed.data.isPublished,
    })
    .eq("id", user.id);

  if (error) return fromPostgrestError(error);
  revalidatePath("/teacher/profile");
  revalidatePath("/teachers");
  return ok(undefined);
}

const windowSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((w) => w.endMinute > w.startMinute, "종료 시각이 시작 시각보다 늦어야 합니다.");

/** Replaces the whole weekly grid: simpler to reason about than diffing rows. */
export async function replaceAvailabilityAction(
  windows: z.input<typeof windowSchema>[],
): Promise<ActionResult<undefined>> {
  const parsed = z.array(windowSchema).max(60).safeParse(windows);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "시간표를 확인해 주세요.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { error: deleteError } = await supabase
    .from("teacher_availability")
    .delete()
    .eq("teacher_id", user.id);
  if (deleteError) return fromPostgrestError(deleteError);

  if (parsed.data.length > 0) {
    const { error } = await supabase.from("teacher_availability").insert(
      parsed.data.map((w) => ({
        teacher_id: user.id,
        weekday: w.weekday,
        start_minute: w.startMinute,
        end_minute: w.endMinute,
      })),
    );
    if (error) return fromPostgrestError(error);
  }

  revalidatePath("/teacher/profile");
  return ok(undefined);
}
