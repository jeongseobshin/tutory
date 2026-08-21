"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fromPostgrestError, ok, type ActionResult } from "@/lib/action-result";
import type { Tables } from "@/lib/supabase/database.types";

export async function startLessonAction(lessonId: string): Promise<ActionResult<Tables<"lessons">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_lesson", { p_lesson_id: lessonId });
  if (error) return fromPostgrestError(error);
  revalidatePath("/lessons");
  return ok(data);
}

export async function endLessonAction(lessonId: string): Promise<ActionResult<Tables<"lessons">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("end_lesson", { p_lesson_id: lessonId });
  if (error) return fromPostgrestError(error);
  revalidatePath("/lessons");
  revalidatePath(`/lessons/${lessonId}`);
  return ok(data);
}

export async function cancelLessonAction(
  lessonId: string,
  reason: string,
): Promise<ActionResult<Tables<"lessons">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_lesson", {
    p_lesson_id: lessonId,
    p_reason: reason.trim() || undefined,
  });
  if (error) return fromPostgrestError(error);
  revalidatePath("/lessons");
  revalidatePath("/wallet");
  return ok(data);
}

export async function markNoShowAction(lessonId: string): Promise<ActionResult<Tables<"lessons">>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_no_show", { p_lesson_id: lessonId });
  if (error) return fromPostgrestError(error);
  revalidatePath("/teacher/schedule");
  return ok(data);
}

export async function setLessonTopicAction(
  lessonId: string,
  topic: string,
): Promise<ActionResult<undefined>> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({ topic: topic.trim() || null })
    .eq("id", lessonId);
  if (error) return fromPostgrestError(error);
  revalidatePath(`/lessons/${lessonId}`);
  return ok(undefined);
}
