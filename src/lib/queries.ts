import type { PostgrestError } from "@supabase/supabase-js";

/**
 * `lessons.teacher_id`, `booking_requests.teacher_id` and `payouts.teacher_id`
 * all point at `teacher_profiles`, not `profiles` — so a teacher's name has to
 * be reached one hop further in. The inner hint disambiguates against the
 * many-to-many path through `student_teachers`.
 *
 * The student-side columns do reference `profiles` directly, so those embeds
 * stay one level deep; `PERSON_COLUMNS` keeps both shapes consistent.
 */
// These are declared as literals rather than built by a helper because the
// supabase-js types parse the select string at the type level, and a function's
// return type would erase it to `string`.
export const LESSON_TEACHER =
  "teacher_profiles!lessons_teacher_id_fkey(profiles!teacher_profiles_id_fkey(full_name, avatar_url, country))" as const;

export const REQUEST_TEACHER =
  "teacher_profiles!booking_requests_teacher_id_fkey(profiles!teacher_profiles_id_fkey(full_name, avatar_url, country))" as const;

export const PAYOUT_TEACHER =
  "teacher_profiles!payouts_teacher_id_fkey(profiles!teacher_profiles_id_fkey(full_name, avatar_url, country))" as const;

/** Student-side columns reference `profiles` directly, so one hop is enough. */
export const LESSON_STUDENT =
  "profiles!lessons_student_id_fkey(full_name, avatar_url, country)" as const;

export const REQUEST_STUDENT =
  "profiles!booking_requests_student_id_fkey(full_name, avatar_url, country)" as const;

export interface EmbeddedPerson {
  full_name: string;
  avatar_url: string | null;
  country?: string | null;
}

const UNKNOWN_PERSON: EmbeddedPerson = { full_name: "이름 없음", avatar_url: null, country: null };

/** Reads the nested `teacher_profiles.profiles` shape produced by `teacherEmbed`. */
export function unwrapTeacher(row: { teacher_profiles?: unknown } | null): EmbeddedPerson {
  const nested = (row?.teacher_profiles as { profiles?: EmbeddedPerson } | null)?.profiles;
  return nested ?? UNKNOWN_PERSON;
}

/** Reads the flat shape produced by `studentEmbed`. */
export function unwrapPerson(row: { profiles?: unknown } | null): EmbeddedPerson {
  return (row?.profiles as EmbeddedPerson | null) ?? UNKNOWN_PERSON;
}

/**
 * Throws instead of rendering an empty page.
 *
 * A mistyped embed or a policy change makes PostgREST return an error, not an
 * empty list. Swallowing that shows a convincing "아직 없습니다" screen for data
 * that is actually there — which is exactly how a broken teacher embed went
 * unnoticed. Failing loudly puts it in front of whoever can fix it.
 */
export function must<T>(result: { data: T | null; error: PostgrestError | null }, context: string): T {
  if (result.error) {
    throw new Error(`${context} 조회 실패: ${result.error.message} (${result.error.code})`);
  }
  return (result.data ?? []) as T;
}
