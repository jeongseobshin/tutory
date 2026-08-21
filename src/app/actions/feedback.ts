"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";
import type { Tables } from "@/lib/supabase/database.types";

const score = z.coerce.number().int().min(1).max(5).optional();

const liveSchema = z.object({
  lessonId: z.string().uuid(),
  body: z.string().trim().min(1, "피드백 내용을 입력해 주세요.").max(2000),
  offsetSeconds: z.coerce.number().int().min(0).optional(),
  quotedText: z.string().trim().max(500).optional(),
  correctedText: z.string().trim().max(500).optional(),
});

const summarySchema = z.object({
  lessonId: z.string().uuid(),
  body: z.string().trim().min(1, "총평을 입력해 주세요.").max(4000),
  pronunciation: score,
  fluency: score,
  grammar: score,
  vocabulary: score,
  homework: z.string().trim().max(2000).optional(),
  newVocabulary: z.array(z.string().trim().min(1)).max(30).optional(),
});

export async function addLiveFeedbackAction(
  input: z.input<typeof liveSchema>,
): Promise<ActionResult<Tables<"lesson_feedback">>> {
  const parsed = liveSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { data, error } = await supabase
    .from("lesson_feedback")
    .insert({
      lesson_id: parsed.data.lessonId,
      teacher_id: user.id,
      kind: "live",
      body: parsed.data.body,
      offset_seconds: parsed.data.offsetSeconds ?? null,
      quoted_text: parsed.data.quotedText || null,
      corrected_text: parsed.data.correctedText || null,
    })
    .select()
    .single();

  if (error) return fromPostgrestError(error);
  return ok(data);
}

export async function saveSummaryFeedbackAction(
  input: z.input<typeof summarySchema>,
): Promise<ActionResult<Tables<"lesson_feedback">>> {
  const parsed = summarySchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const row = {
    lesson_id: parsed.data.lessonId,
    teacher_id: user.id,
    kind: "summary" as const,
    body: parsed.data.body,
    pronunciation: parsed.data.pronunciation ?? null,
    fluency: parsed.data.fluency ?? null,
    grammar: parsed.data.grammar ?? null,
    vocabulary: parsed.data.vocabulary ?? null,
    homework: parsed.data.homework || null,
    new_vocabulary: parsed.data.newVocabulary ?? [],
  };

  // A unique index allows only one wrap-up per lesson, so edit it in place.
  const { data: existing } = await supabase
    .from("lesson_feedback")
    .select("id")
    .eq("lesson_id", parsed.data.lessonId)
    .eq("kind", "summary")
    .maybeSingle();

  const query = existing
    ? supabase.from("lesson_feedback").update(row).eq("id", existing.id).select().single()
    : supabase.from("lesson_feedback").insert(row).select().single();

  const { data, error } = await query;
  if (error) return fromPostgrestError(error);

  revalidatePath(`/lessons/${parsed.data.lessonId}`);
  revalidatePath("/lessons");
  return ok(data);
}

export async function deleteFeedbackAction(id: string): Promise<ActionResult<undefined>> {
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_feedback").delete().eq("id", id);
  if (error) return fromPostgrestError(error);
  return ok(undefined);
}
