"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { COMMON_TIMEZONES } from "@/lib/time";
import { supabaseUrl } from "@/lib/supabase/env";

const emailSchema = z.string().trim().toLowerCase().email("올바른 이메일 주소를 입력해 주세요.");
const passwordSchema = z
  .string()
  .min(8, "비밀번호는 8자 이상이어야 합니다.")
  .max(72, "비밀번호는 72자 이하여야 합니다.");

const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(1, "이름을 입력해 주세요.").max(60),
  role: z.enum(["student", "teacher"]),
  timezone: z.string().refine((v) => (COMMON_TIMEZONES as readonly string[]).includes(v), {
    message: "시간대를 선택해 주세요.",
  }),
});

export async function signUpAction(formData: FormData): Promise<ActionResult<{ needsEmailConfirm: boolean }>> {
  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    fullName: formData.get("fullName"),
    role: formData.get("role"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // Read by the handle_new_user trigger to build the profile.
      data: {
        full_name: parsed.data.fullName,
        role: parsed.data.role,
        timezone: parsed.data.timezone,
      },
    },
  });

  if (error) {
    if (error.message.includes("already registered")) {
      return fail("DUPLICATE", "이미 가입된 이메일입니다. 로그인해 주세요.");
    }
    return fail("SIGNUP_FAILED", error.message);
  }

  // With email confirmation on, there is no session until the link is clicked.
  return ok({ needsEmailConfirm: !data.session });
}

export async function signInAction(formData: FormData): Promise<ActionResult<{ next: string }>> {
  const parsed = z
    .object({ email: emailSchema, password: z.string().min(1, "비밀번호를 입력해 주세요.") })
    .safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return fail("SIGNIN_FAILED", "이메일 또는 비밀번호가 올바르지 않습니다.");
  }

  const next = String(formData.get("next") ?? "");
  revalidatePath("/", "layout");
  return ok({ next: next.startsWith("/") ? next : "/dashboard" });
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

const profileSchema = z.object({
  fullName: z.string().trim().min(1, "이름을 입력해 주세요.").max(60),
  timezone: z.string().min(1),
  bio: z.string().trim().max(1000).optional(),
  country: z.string().trim().max(60).optional(),
});

export async function updateProfileAction(formData: FormData): Promise<ActionResult<undefined>> {
  const parsed = profileSchema.safeParse({
    fullName: formData.get("fullName"),
    timezone: formData.get("timezone"),
    bio: formData.get("bio") ?? undefined,
    country: formData.get("country") ?? undefined,
  });
  if (!parsed.success) {
    return fail("INVALID_INPUT", parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: parsed.data.fullName,
      timezone: parsed.data.timezone,
      bio: parsed.data.bio || null,
      country: parsed.data.country || null,
    })
    .eq("id", user.id);

  if (error) return fail("UPDATE_FAILED", error.message);
  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return ok(undefined);
}

/**
 * Records the avatar the browser just uploaded to the `avatars` bucket.
 * The URL must point at that bucket, so a caller cannot make the app render an
 * arbitrary remote image as someone's profile picture.
 */
export async function setAvatarAction(publicUrl: string | null): Promise<ActionResult<undefined>> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("NOT_AUTHORIZED", "로그인이 필요합니다.");

  if (publicUrl !== null) {
    const expectedPrefix = `${supabaseUrl()}/storage/v1/object/public/avatars/${user.id}/`;
    if (!publicUrl.startsWith(expectedPrefix)) {
      return fail("INVALID_INPUT", "허용되지 않은 이미지 주소입니다.");
    }
  }

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: publicUrl })
    .eq("id", user.id);
  if (error) return fail("UPDATE_FAILED", error.message);

  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return ok(undefined);
}
