import { Sim, nextWeekday, type Actor } from "./harness";
import type { Cast } from "./scenarios";

/**
 * Round two: the awkward cases. Races, timezone maths, exact window boundaries,
 * storage paths and the constraints that only bite at the edges.
 */

// ---------------------------------------------------------------------------
// Races on the same slot
// ---------------------------------------------------------------------------
export async function actRaces(sim: Sim, cast: Cast): Promise<void> {
  const { emma, jisoo, minho } = cast;
  const startDate = nextWeekday(1, 10);
  const slot = JSON.stringify([{ weekday: 1, startMinute: 210 }]); // 03:30Z, inside 00:00-04:00Z

  // Top both students up so credit is never the reason a booking fails here.
  for (const [student, key] of [
    [jisoo, "race-jisoo"],
    [minho, "race-minho"],
  ] as const) {
    const [order] = await sim.as<{ id: string }>(
      student,
      "select * from create_topup_order(3, 'card', $1)",
      [key],
    );
    await sim.admin("select confirm_topup_order($1, null, null, null)", [order!.id]);
  }

  const [first] = await sim.as<{ id: string }>(
    jisoo,
    "select * from submit_booking_request($1, 30, 1, $2, $3::jsonb, null)",
    [emma.id, startDate, slot],
  );

  // The second student is stopped at submit time, before any credit moves.
  await sim.expectFailure(
    minho,
    "select submit_booking_request($1, 30, 1, $2, $3::jsonb, null)",
    [emma.id, startDate, slot],
    "SLOT_CONFLICT",
    "다른 학생이 대기 중인 같은 시간대는 신청할 수 없다",
  );
  const minhoWallet = await sim.wallet(minho.id);
  sim.equals(minhoWallet.reserved_minutes, 0, "거부된 신청은 시간을 예약하지 않는다");

  // Now force the race the submit check normally prevents: two pending requests
  // for the same slot. Only one may survive acceptance.
  const [smuggled] = await sim.admin<{ id: string }>(
    `insert into booking_requests
       (student_id, teacher_id, duration_minutes, weeks, start_date, slots,
        total_minutes, proposed_by, expires_at, credit_held)
     values ($1, $2, 30, 1, $3, $4::jsonb, 30, $1, now() + interval '1 day', true)
     returning id`,
    [minho.id, emma.id, startDate, slot],
  );
  await sim.admin("select apply_credit($1, 'booking_hold', 0, 30, $2, null, null, 'race')", [
    minho.id,
    smuggled!.id,
  ]);

  await sim.as(emma, "select respond_to_booking_request($1, true, null)", [first!.id]);
  await sim.expectFailure(
    emma,
    "select respond_to_booking_request($1, true, null)",
    [smuggled!.id],
    "SLOT_CONFLICT",
    "이미 확정된 시간은 두 번 수락되지 않는다",
  );

  // The failed acceptance must roll back entirely: the hold is still intact.
  const afterRace = await sim.wallet(minho.id);
  sim.equals(afterRace.reserved_minutes, 30, "실패한 수락은 예약을 그대로 남긴다");
  const [stillPending] = await sim.admin<{ status: string }>(
    "select status from booking_requests where id = $1",
    [smuggled!.id],
  );
  sim.equals(stillPending?.status, "pending", "실패한 수락은 신청 상태를 바꾸지 않는다");

  // The student can take their time back.
  await sim.as(minho, "select withdraw_booking_request($1)", [smuggled!.id]);
  const withdrawn = await sim.wallet(minho.id);
  sim.equals(withdrawn.reserved_minutes, 0, "철회하면 예약이 반환된다");

  await sim.expectFailure(
    minho,
    "select withdraw_booking_request($1)",
    [smuggled!.id],
    "ILLEGAL_TRANSITION",
    "이미 철회한 신청을 다시 철회할 수 없다",
  );
  await sim.expectFailure(
    jisoo,
    "select withdraw_booking_request($1)",
    [first!.id],
    "ILLEGAL_TRANSITION",
    "수락된 신청은 철회할 수 없다",
  );
}

// ---------------------------------------------------------------------------
// Timezone arithmetic
// ---------------------------------------------------------------------------
export async function actTimezones(sim: Sim, cast: Cast): Promise<void> {
  const { emma } = cast;

  // Monday, 60 minutes past midnight UTC, repeated for three weeks.
  const monday = nextWeekday(1, 4);
  const rows = await sim.admin<{ starts_at: Date }>(
    "select starts_at from expand_weekly_plan($1, $2::jsonb, 3) order by 1",
    [monday, JSON.stringify([{ weekday: 1, startMinute: 60 }])],
  );
  sim.equals(rows.length, 3, "3주 계획은 수업 3회로 펼쳐진다");

  const iso = rows.map((r) => new Date(r.starts_at).toISOString());
  sim.equals(iso[0], `${monday}T01:00:00.000Z`, "첫 수업이 정확한 UTC 시각에 생성된다");
  const weekApart =
    new Date(iso[1]!).getTime() - new Date(iso[0]!).getTime() === 7 * 86_400_000 &&
    new Date(iso[2]!).getTime() - new Date(iso[1]!).getTime() === 7 * 86_400_000;
  sim.check(weekApart, "주간 반복이 정확히 7일 간격이다");

  // A slot whose weekday precedes the start date rolls forward, never back.
  const sunday = await sim.admin<{ starts_at: Date }>(
    "select starts_at from expand_weekly_plan($1, $2::jsonb, 1)",
    [monday, JSON.stringify([{ weekday: 0, startMinute: 120 }])],
  );
  const rolled = new Date(sunday[0]!.starts_at);
  sim.check(
    rolled.getTime() > Date.parse(`${monday}T00:00:00Z`),
    "시작일보다 앞선 요일은 다음 주로 밀린다",
    rolled.toISOString(),
  );
  sim.equals(rolled.getUTCDay(), 0, "밀려난 수업도 요일이 유지된다");

  // The availability check is done in UTC, so an early-morning UTC window is
  // an evening window in Seoul and must still be bookable.
  const [row] = await sim.admin<{ ok: boolean }>(
    `select exists (
       select 1 from teacher_availability
        where teacher_id = $1 and weekday = 1 and start_minute <= 60 and end_minute >= 120
     ) as ok`,
    [emma.id],
  );
  sim.check(row?.ok === true, "UTC 기준 가용 시간이 그대로 저장되어 조회된다");
}

// ---------------------------------------------------------------------------
// Room window boundaries
// ---------------------------------------------------------------------------
export async function actRoomWindows(sim: Sim, cast: Cast): Promise<void> {
  // A dedicated pair, so these boundary fixtures cannot collide with the
  // lessons the earlier acts booked (the overlap constraint is real).
  const teacher = await sim.createUser("window-teacher@tutory.app", "Window Tutor", "teacher");
  const student = await sim.createUser("window-student@tutory.app", "창가학생", "student");
  void cast;

  const created: string[] = [];

  /** One lesson at a time: created, used, then removed before the next. */
  async function freshLesson(offset: string): Promise<string> {
    if (created.length > 0) {
      await sim.admin("delete from lessons where id = any($1::uuid[])", [created.splice(0)]);
    }
    const [row] = await sim.admin<{ id: string }>(
      `insert into lessons (student_id, teacher_id, starts_at, duration_minutes)
       values ($1, $2, now() + interval '${offset}', 30)
       returning id`,
      [student.id, teacher.id],
    );
    created.push(row!.id);
    return row!.id;
  }

  const tooEarly = await freshLesson("11 minutes");
  await sim.expectFailure(
    student,
    "select start_lesson($1)",
    [tooEarly],
    "ROOM_NOT_OPEN",
    "시작 11분 전에는 입장할 수 없다",
  );

  const justOpen = await freshLesson("9 minutes");
  const [opened] = await sim.as<{ status: string }>(student, "select * from start_lesson($1)", [
    justOpen,
  ]);
  sim.equals(opened?.status, "live", "시작 9분 전에는 입장할 수 있다");

  // 30-minute lesson + 15-minute grace = closed 46 minutes after the start.
  const stale = await freshLesson("-46 minutes");
  await sim.expectFailure(
    student,
    "select start_lesson($1)",
    [stale],
    "ROOM_CLOSED",
    "종료 15분이 지나면 입장할 수 없다",
  );

  const withinGrace = await freshLesson("-40 minutes");
  const [late] = await sim.as<{ status: string }>(student, "select * from start_lesson($1)", [
    withinGrace,
  ]);
  sim.equals(late?.status, "live", "종료 후 유예 시간 안에는 입장할 수 있다");

  // A no-show cannot be declared before the 15-minute grace has elapsed.
  const early = await freshLesson("5 minutes");
  await sim.expectFailure(
    teacher,
    "select mark_no_show($1)",
    [early],
    "ROOM_NOT_OPEN",
    "시작 15분 전에는 노쇼 처리할 수 없다",
  );

  // Ending a lesson that never started is not a valid transition.
  const neverStarted = await freshLesson("2 hours");
  await sim.expectFailure(
    teacher,
    "select end_lesson($1)",
    [neverStarted],
    "ILLEGAL_TRANSITION",
    "시작하지 않은 수업은 종료할 수 없다",
  );

  // Nothing from this act should reach settlement.
  await sim.admin("delete from lessons where student_id = $1", [student.id]);
  await sim.admin("delete from auth.users where id = any($1::uuid[])", [[teacher.id, student.id]]);
}

// ---------------------------------------------------------------------------
// Chat and storage rules
// ---------------------------------------------------------------------------
export async function actChatRules(sim: Sim, cast: Cast): Promise<void> {
  const { emma, jisoo, yuna } = cast;

  const [lesson] = await sim.admin<{ id: string }>(
    `insert into lessons (student_id, teacher_id, starts_at, duration_minutes)
     values ($1, $2, now() + interval '30 days', 60) returning id`,
    [jisoo.id, emma.id],
  );

  await sim.expectFailure(
    jisoo,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'text', '   ')",
    [lesson!.id, jisoo.id],
    "message_has_content",
    "공백만 있는 메시지는 저장되지 않는다",
  );

  await sim.expectFailure(
    jisoo,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'image', 'no file')",
    [lesson!.id, jisoo.id],
    "message_has_content",
    "첨부 없는 이미지 메시지는 저장되지 않는다",
  );

  // Clients must not forge system messages.
  await sim.expectFailure(
    jisoo,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'system', '수업이 종료되었습니다.')",
    [lesson!.id, jisoo.id],
    "row-level security",
    "시스템 메시지는 클라이언트가 만들 수 없다",
  );

  const [message] = await sim.as<{ id: string }>(
    jisoo,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'text', 'hi') returning id",
    [lesson!.id, jisoo.id],
  );

  // Only the author may edit or soft-delete. An UPDATE whose USING clause
  // matches nothing affects zero rows rather than raising, so the invariant to
  // check is that the text is untouched.
  await sim.as(emma, "update lesson_messages set body = 'tampered' where id = $1", [message!.id]);
  const [untouched] = await sim.admin<{ body: string }>(
    "select body from lesson_messages where id = $1",
    [message!.id],
  );
  sim.equals(untouched?.body, "hi", "남의 메시지는 수정되지 않는다");
  await sim.as(jisoo, "update lesson_messages set deleted_at = now() where id = $1", [message!.id]);
  const [deleted] = await sim.admin<{ deleted_at: Date | null }>(
    "select deleted_at from lesson_messages where id = $1",
    [message!.id],
  );
  sim.check(deleted?.deleted_at !== null, "본인 메시지는 삭제 표시할 수 있다");

  // Reactions and read receipts follow the same access rules.
  await sim.as(
    emma,
    "insert into message_reactions (message_id, user_id, emoji) values ($1, $2, '👍')",
    [message!.id, emma.id],
  );
  await sim.expectFailure(
    yuna,
    "insert into message_reactions (message_id, user_id, emoji) values ($1, $2, '👍')",
    [message!.id, yuna.id],
    "row-level security",
    "제3자는 메시지에 반응할 수 없다",
  );
  await sim.expectFailure(
    yuna,
    "insert into message_receipts (message_id, user_id) values ($1, $2)",
    [message!.id, yuna.id],
    "row-level security",
    "제3자는 읽음 표시를 남길 수 없다",
  );

  // Storage: the lesson id in the object path is what gates access.
  const canRead = await sim.as<{ ok: boolean }>(
    jisoo,
    "select can_access_lesson($1) as ok",
    [lesson!.id],
  );
  const cannotRead = await sim.as<{ ok: boolean }>(
    yuna,
    "select can_access_lesson($1) as ok",
    [lesson!.id],
  );
  sim.check(canRead[0]?.ok === true, "수업 참가자는 첨부파일에 접근할 수 있다");
  sim.check(cannotRead[0]?.ok === false, "제3자는 첨부파일에 접근할 수 없다");

  await sim.admin("delete from lessons where id = $1", [lesson!.id]);
}

// ---------------------------------------------------------------------------
// Notifications reach the right person
// ---------------------------------------------------------------------------
export async function actNotifications(sim: Sim, cast: Cast): Promise<void> {
  const { emma, jisoo, yuna } = cast;

  const teacherInbox = await sim.admin<{ n: string }>(
    "select count(*) as n from notifications where user_id = $1 and kind = 'booking_request'",
    [emma.id],
  );
  sim.check(Number(teacherInbox[0]?.n) > 0, "선생님은 신청 알림을 받는다");

  const studentInbox = await sim.admin<{ n: string }>(
    "select count(*) as n from notifications where user_id = $1 and kind in ('booking_accepted','payment')",
    [jisoo.id],
  );
  sim.check(Number(studentInbox[0]?.n) > 0, "학생은 수락·결제 알림을 받는다");

  // RLS: a user sees only their own notifications.
  const own = await sim.as<{ n: string }>(jisoo, "select count(*) as n from notifications");
  const total = await sim.admin<{ n: string }>(
    "select count(*) as n from notifications where user_id = $1",
    [jisoo.id],
  );
  sim.equals(own[0]?.n, total[0]?.n, "학생은 자기 알림만 조회한다");

  const leak = await sim.as<{ n: string }>(
    yuna,
    "select count(*) as n from notifications where user_id = $1",
    [jisoo.id],
  );
  sim.equals(leak[0]?.n, "0", "다른 사람의 알림은 조회되지 않는다");
}

// ---------------------------------------------------------------------------
// A student working with several teachers at once
// ---------------------------------------------------------------------------
export async function actMultipleTeachers(sim: Sim, cast: Cast): Promise<void> {
  const { emma, liam, yuna } = cast;

  const [order] = await sim.as<{ id: string }>(
    yuna,
    "select * from create_topup_order(6, 'tosspay', 'multi-yuna')",
  );
  await sim.admin("select confirm_topup_order($1, null, null, null)", [order!.id]);
  // Measured relative to whatever this student already had.
  const opening = await sim.wallet(yuna.id);

  const monday = nextWeekday(1, 12);
  const friday = nextWeekday(5, 12);

  const [withEmma] = await sim.as<{ id: string }>(
    yuna,
    "select * from submit_booking_request($1, 60, 2, $2, $3::jsonb, null)",
    [emma.id, monday, JSON.stringify([{ weekday: 1, startMinute: 0 }])],
  );
  const [withLiam] = await sim.as<{ id: string }>(
    yuna,
    "select * from submit_booking_request($1, 30, 2, $2, $3::jsonb, null)",
    [liam.id, friday, JSON.stringify([{ weekday: 5, startMinute: 180 }])],
  );

  const holds = await sim.wallet(yuna.id);
  sim.equals(holds.reserved_minutes, 180, "두 선생님에게 동시에 신청하면 각각 예약된다");

  await sim.as(emma, "select respond_to_booking_request($1, true, null)", [withEmma!.id]);
  await sim.as(liam, "select respond_to_booking_request($1, true, null)", [withLiam!.id]);

  const followed = await sim.as<{ n: string }>(
    yuna,
    "select count(*) as n from student_teachers where student_id = $1",
    [yuna.id],
  );
  sim.equals(followed[0]?.n, "2", "학생은 여러 선생님을 동시에 담을 수 있다");

  const byTeacher = await sim.as<{ teacher_id: string; n: string }>(
    yuna,
    "select teacher_id, count(*) as n from lessons where student_id = $1 group by teacher_id order by teacher_id",
    [yuna.id],
  );
  sim.equals(byTeacher.length, 2, "선생님별로 수업이 나뉘어 조회된다");
  sim.equals(
    byTeacher.reduce((s, r) => s + Number(r.n), 0),
    4,
    "두 신청에서 수업 4회가 생성된다",
  );

  const spent = await sim.wallet(yuna.id);
  sim.equals(spent.reserved_minutes, 0, "두 수락 후 예약분이 남지 않는다");
  sim.equals(
    opening.balance_minutes - spent.balance_minutes,
    180,
    "두 수락 후 잔액이 정확히 180분 차감된다",
  );
}

// ---------------------------------------------------------------------------
// Settlement period boundaries
// ---------------------------------------------------------------------------
export async function actSettlementBoundaries(sim: Sim, cast: Cast): Promise<void> {
  const { master, liam, jisoo } = cast;

  // Two completed lessons: one on the period's first day, one on the day after
  // the period ends. Only the first may be settled.
  const [inside] = await sim.admin<{ id: string }>(
    `insert into lessons (student_id, teacher_id, starts_at, duration_minutes, status, actual_minutes, ended_at)
     values ($1, $2, timestamptz '2030-03-01 00:00:00Z', 60, 'completed', 60, now()) returning id`,
    [jisoo.id, liam.id],
  );
  const [outside] = await sim.admin<{ id: string }>(
    `insert into lessons (student_id, teacher_id, starts_at, duration_minutes, status, actual_minutes, ended_at)
     values ($1, $2, timestamptz '2030-04-01 00:00:00Z', 60, 'completed', 60, now()) returning id`,
    [jisoo.id, liam.id],
  );

  const payouts = await sim.as<{ id: string; billable_minutes: number }>(
    master,
    "select * from generate_payouts('2030-03-01', '2030-04-01')",
  );
  sim.equals(payouts.length, 1, "기간 안의 수업만 정산된다");
  sim.equals(payouts[0]?.billable_minutes, 60, "기간 경계의 첫날 수업은 포함된다");

  const settled = await sim.admin<{ lesson_id: string }>(
    "select lesson_id from payout_lessons where payout_id = $1",
    [payouts[0]!.id],
  );
  sim.equals(settled.map((r) => r.lesson_id), [inside!.id], "종료일 당일 수업은 제외된다");

  await sim.expectFailure(
    master,
    "select generate_payouts('2030-04-01', '2030-03-01')",
    [],
    "INVALID_PERIOD",
    "시작일이 종료일보다 늦으면 정산할 수 없다",
  );

  // An overlapping period must not re-settle what is already paid out.
  const overlapping = await sim.as<{ billable_minutes: number }>(
    master,
    "select * from generate_payouts('2030-02-01', '2030-05-01')",
  );
  const overlappingMinutes = overlapping.reduce((s, p) => s + p.billable_minutes, 0);
  sim.equals(overlappingMinutes, 60, "겹치는 기간을 정산해도 남은 수업만 반영된다");

  await sim.admin("delete from lessons where id = any($1::uuid[])", [[inside!.id, outside!.id]]);
}

// ---------------------------------------------------------------------------
// Master oversight
// ---------------------------------------------------------------------------
export async function actMasterOversight(sim: Sim, cast: Cast): Promise<void> {
  const { master } = cast;

  const [lessons] = await sim.as<{ n: string }>(master, "select count(*) as n from lessons");
  const [allLessons] = await sim.admin<{ n: string }>("select count(*) as n from lessons");
  sim.equals(lessons?.n, allLessons?.n, "관리자는 모든 수업을 볼 수 있다");

  const [wallets] = await sim.as<{ n: string }>(master, "select count(*) as n from wallets");
  const [allWallets] = await sim.admin<{ n: string }>("select count(*) as n from wallets");
  sim.equals(wallets?.n, allWallets?.n, "관리자는 모든 지갑을 볼 수 있다");

  const [orders] = await sim.as<{ n: string }>(master, "select count(*) as n from payment_orders");
  const [allOrders] = await sim.admin<{ n: string }>("select count(*) as n from payment_orders");
  sim.equals(orders?.n, allOrders?.n, "관리자는 모든 결제 내역을 볼 수 있다");

  // Even the master must not write credit by hand — it goes through the RPCs.
  await sim.expectFailure(
    master,
    "update wallets set balance_minutes = 99999 where student_id = $1",
    [cast.jisoo.id],
    "permission denied",
    "관리자도 지갑을 직접 수정할 수 없다",
  );
}

// ---------------------------------------------------------------------------
// Deleting an account must not orphan money
// ---------------------------------------------------------------------------
export async function actAccountDeletion(sim: Sim): Promise<void> {
  const doomed: Actor = await sim.createUser("doomed@tutory.app", "탈퇴예정", "student");
  const [order] = await sim.as<{ id: string }>(
    doomed,
    "select * from create_topup_order(1, 'card', 'doomed-1')",
  );
  await sim.admin("select confirm_topup_order($1, null, null, null)", [order!.id]);

  await sim.admin("delete from auth.users where id = $1", [doomed.id]);

  const leftovers = await sim.admin<{ n: string }>(
    `select (
       (select count(*) from wallets where student_id = $1) +
       (select count(*) from credit_ledger where student_id = $1) +
       (select count(*) from payment_orders where student_id = $1) +
       (select count(*) from profiles where id = $1)
     )::text as n`,
    [doomed.id],
  );
  sim.equals(leftovers[0]?.n, "0", "계정을 지우면 지갑·원장·결제 기록이 함께 정리된다");
}

// ---------------------------------------------------------------------------
// Counter-offers: the teacher proposes an alternative instead of declining
// ---------------------------------------------------------------------------
export async function actCounterOffers(sim: Sim, cast: Cast): Promise<void> {
  const { emma, liam, jisoo, yuna } = cast;

  const [order] = await sim.as<{ id: string }>(
    jisoo,
    "select * from create_topup_order(5, 'card', 'counter-jisoo')",
  );
  await sim.admin("select confirm_topup_order($1, null, null, null)", [order!.id]);
  const opening = await sim.wallet(jisoo.id);

  const wanted = nextWeekday(3, 45);
  const [request] = await sim.as<{ id: string; total_minutes: number }>(
    jisoo,
    "select * from submit_booking_request($1, 60, 2, $2, $3::jsonb, $4)",
    [emma.id, wanted, JSON.stringify([{ weekday: 3, startMinute: 30 }]), "수요일 오전이면 좋겠어요"],
  );
  const held = await sim.wallet(jisoo.id);
  sim.equals(held.reserved_minutes, 120, "제안 전에는 학생 시간이 예약되어 있다");

  // Only the teacher the request is addressed to may counter it.
  await sim.expectFailure(
    liam,
    "select counter_booking_request($1, 60, 2, $2, $3::jsonb, null)",
    [request!.id, wanted, JSON.stringify([{ weekday: 3, startMinute: 150 }])],
    "NOT_AUTHORIZED",
    "다른 선생님은 대안을 제안할 수 없다",
  );

  // A counter-offer must obey the same schedule rules as a request.
  await sim.expectFailure(
    emma,
    "select counter_booking_request($1, 45, 2, $2, $3::jsonb, null)",
    [request!.id, wanted, JSON.stringify([{ weekday: 3, startMinute: 150 }])],
    "INVALID_DURATION",
    "대안도 30분 단위여야 한다",
  );

  const [counter] = await sim.as<{ id: string; status: string; total_minutes: number }>(
    emma,
    "select * from counter_booking_request($1, 90, 2, $2, $3::jsonb, $4)",
    [
      request!.id,
      wanted,
      JSON.stringify([{ weekday: 3, startMinute: 150 }]),
      "그 시간은 어렵고, 30분 뒤 90분 수업은 어떠세요?",
    ],
  );
  sim.equals(counter?.status, "countered", "선생님이 대안을 제안한다");
  sim.equals(counter?.total_minutes, 180, "대안의 총 시간이 다시 계산된다");

  const [originalNow] = await sim.admin<{ status: string; credit_held: boolean }>(
    "select status, credit_held from booking_requests where id = $1",
    [request!.id],
  );
  sim.equals(originalNow?.status, "declined", "원래 신청은 응답 완료로 정리된다");

  const afterCounter = await sim.wallet(jisoo.id);
  sim.equals(
    afterCounter.reserved_minutes,
    0,
    "대안이 오면 학생의 예약은 일단 해제된다",
  );
  sim.equals(
    afterCounter.balance_minutes,
    opening.balance_minutes,
    "대안 제안만으로는 잔액이 변하지 않는다",
  );

  sim.check(
    await sim
      .admin<{ n: string }>(
        "select count(*) as n from notifications where user_id = $1 and kind = 'booking_countered'",
        [jisoo.id],
      )
      .then((rows) => Number(rows[0]?.n) > 0),
    "학생이 대안 제안 알림을 받는다",
  );

  // Nobody else may answer on the student's behalf.
  await sim.expectFailure(
    yuna,
    "select respond_to_counter_offer($1, true, null)",
    [counter!.id],
    "NOT_AUTHORIZED",
    "제3자는 대안 제안에 응답할 수 없다",
  );
  // Nor may the teacher accept their own proposal.
  await sim.expectFailure(
    emma,
    "select respond_to_booking_request($1, true, null)",
    [counter!.id],
    "ILLEGAL_TRANSITION",
    "선생님이 자기 제안을 스스로 수락할 수 없다",
  );

  const [accepted] = await sim.as<{ status: string }>(
    jisoo,
    "select * from respond_to_counter_offer($1, true, null)",
    [counter!.id],
  );
  sim.equals(accepted?.status, "accepted", "학생이 대안을 수락한다");

  const settled = await sim.wallet(jisoo.id);
  sim.equals(
    opening.balance_minutes - settled.balance_minutes,
    180,
    "수락 시점에 대안의 시간만큼 차감된다",
  );
  sim.equals(settled.reserved_minutes, 0, "수락 후 예약분이 남지 않는다");

  const lessons = await sim.as<{ n: string }>(
    jisoo,
    "select count(*) as n from lessons where booking_request_id = $1",
    [counter!.id],
  );
  sim.equals(lessons[0]?.n, "2", "대안 수락으로 수업 2회가 생성된다");

  await sim.expectFailure(
    jisoo,
    "select respond_to_counter_offer($1, false, null)",
    [counter!.id],
    "ILLEGAL_TRANSITION",
    "이미 수락한 대안에 다시 응답할 수 없다",
  );

  // A student who cannot afford the counter-offer is told so, and nothing moves.
  // A fresh account, so this cannot collide with bookings from earlier acts.
  const broke = await sim.createUser("broke@tutory.app", "빠듯한학생", "student");
  const [smallOrder] = await sim.as<{ id: string }>(
    broke,
    "select * from create_topup_order(1, 'card', 'broke-1')",
  );
  await sim.admin("select confirm_topup_order($1, null, null, null)", [smallOrder!.id]);

  const poorDate = nextWeekday(5, 45);
  const [poorRequest] = await sim.as<{ id: string }>(
    broke,
    "select * from submit_booking_request($1, 30, 1, $2, $3::jsonb, null)",
    [emma.id, poorDate, JSON.stringify([{ weekday: 5, startMinute: 30 }])],
  );
  const [poorCounter] = await sim.as<{ id: string }>(
    emma,
    "select * from counter_booking_request($1, 240, 12, $2, $3::jsonb, null)",
    [poorRequest!.id, poorDate, JSON.stringify([{ weekday: 5, startMinute: 0 }])],
  );
  const beforePoor = await sim.wallet(broke.id);
  await sim.expectFailure(
    broke,
    "select respond_to_counter_offer($1, true, null)",
    [poorCounter!.id],
    "INSUFFICIENT_CREDIT",
    "잔액이 부족하면 대안을 수락할 수 없다",
  );
  const afterPoor = await sim.wallet(broke.id);
  sim.equals(afterPoor, beforePoor, "수락 실패는 지갑을 건드리지 않는다");

  // Declining a counter-offer closes it without touching credit.
  await sim.as(broke, "select respond_to_counter_offer($1, false, $2)", [
    poorCounter!.id,
    "시간이 너무 길어요",
  ]);
  const [declined] = await sim.admin<{ status: string }>(
    "select status from booking_requests where id = $1",
    [poorCounter!.id],
  );
  sim.equals(declined?.status, "declined", "학생이 대안을 거절한다");
  const afterDecline = await sim.wallet(broke.id);
  sim.equals(afterDecline, beforePoor, "대안 거절도 지갑을 건드리지 않는다");

  // An expired counter-offer holds nothing, so the sweep must not double-release.
  const staleDate = nextWeekday(5, 60);
  const [stale] = await sim.as<{ id: string }>(
    broke,
    "select * from submit_booking_request($1, 30, 1, $2, $3::jsonb, null)",
    [emma.id, staleDate, JSON.stringify([{ weekday: 5, startMinute: 30 }])],
  );
  const [staleCounter] = await sim.as<{ id: string }>(
    emma,
    "select * from counter_booking_request($1, 30, 1, $2, $3::jsonb, null)",
    [stale!.id, staleDate, JSON.stringify([{ weekday: 5, startMinute: 60 }])],
  );
  const beforeSweep = await sim.wallet(broke.id);
  await sim.admin("update booking_requests set expires_at = now() - interval '1 minute' where id = $1", [
    staleCounter!.id,
  ]);
  await sim.admin("select expire_booking_requests()");
  const afterSweep = await sim.wallet(broke.id);
  sim.equals(afterSweep, beforeSweep, "예약이 없는 제안이 만료되어도 잔액이 늘지 않는다");
}

// ---------------------------------------------------------------------------
// Master credit adjustment
// ---------------------------------------------------------------------------
export async function actCreditAdjustment(sim: Sim, cast: Cast): Promise<void> {
  const { master, emma, jisoo } = cast;

  const before = await sim.wallet(jisoo.id);

  await sim.expectFailure(
    jisoo,
    "select adjust_student_credit($1, 60, $2)",
    [jisoo.id, "셀프 충전"],
    "NOT_AUTHORIZED",
    "학생은 자기 수업시간을 조정할 수 없다",
  );
  await sim.expectFailure(
    emma,
    "select adjust_student_credit($1, 60, $2)",
    [jisoo.id, "선물"],
    "NOT_AUTHORIZED",
    "선생님도 수업시간을 조정할 수 없다",
  );
  await sim.expectFailure(
    master,
    "select adjust_student_credit($1, 45, $2)",
    [jisoo.id, "잘못된 단위"],
    "INVALID_INPUT",
    "조정은 30분 단위여야 한다",
  );
  await sim.expectFailure(
    master,
    "select adjust_student_credit($1, 60, $2)",
    [jisoo.id, "   "],
    "INVALID_INPUT",
    "조정에는 사유가 필요하다",
  );
  await sim.expectFailure(
    master,
    "select adjust_student_credit($1, 60, $2)",
    [emma.id, "선생님에게 충전"],
    "NOT_FOUND",
    "선생님 계정에는 수업시간을 넣을 수 없다",
  );

  await sim.as(master, "select adjust_student_credit($1, 60, $2)", [jisoo.id, "장애 보상 1시간"]);
  const credited = await sim.wallet(jisoo.id);
  sim.equals(
    credited.balance_minutes - before.balance_minutes,
    60,
    "관리자가 보상 수업시간을 지급한다",
  );

  const [entry] = await sim.admin<{ reason: string; memo: string }>(
    "select reason, memo from credit_ledger where student_id = $1 order by id desc limit 1",
    [jisoo.id],
  );
  sim.equals(entry?.reason, "admin_adjustment", "조정 내역이 원장에 남는다");
  sim.equals(entry?.memo, "장애 보상 1시간", "조정 사유가 원장에 남는다");

  // A negative adjustment may not push the wallet below what is already held.
  const current = await sim.wallet(jisoo.id);
  await sim.expectFailure(
    master,
    "select adjust_student_credit($1, $2, $3)",
    [jisoo.id, -(current.balance_minutes + 60), "과다 차감"],
    "violates check constraint",
    "잔액보다 많이 차감할 수 없다",
  );
  const unchanged = await sim.wallet(jisoo.id);
  sim.equals(unchanged, current, "실패한 차감은 지갑을 건드리지 않는다");

  await sim.as(master, "select adjust_student_credit($1, -30, $2)", [jisoo.id, "중복 지급 회수"]);
  const clawed = await sim.wallet(jisoo.id);
  sim.equals(current.balance_minutes - clawed.balance_minutes, 30, "관리자가 회수도 할 수 있다");
}
