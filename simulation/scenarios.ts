import { Sim, nextWeekday, type Actor } from "./harness";

const HOUR = 60;

/** Slots are stored in UTC; 01:00Z is 10:00 in Seoul. */
const MON_10_KST = { weekday: 1, startMinute: 60 };
const WED_10_KST = { weekday: 3, startMinute: 60 };
const MON_11_KST = { weekday: 1, startMinute: 120 };
const FRI_10_KST = { weekday: 5, startMinute: 60 };

export interface Cast {
  master: Actor;
  emma: Actor;
  liam: Actor;
  jisoo: Actor;
  minho: Actor;
  yuna: Actor;
}

// ---------------------------------------------------------------------------
// Act 1 — the master sets the platform up
// ---------------------------------------------------------------------------
export async function actMasterOnboarding(sim: Sim): Promise<Cast> {
  const master = await sim.createUser("master@tutory.app", "주인장", "master");
  const emma = await sim.createUser("emma@tutory.app", "Emma Clark", "teacher", "Europe/London");
  const liam = await sim.createUser("liam@tutory.app", "Liam Ford", "teacher", "America/New_York");
  const jisoo = await sim.createUser("jisoo@tutory.app", "김지수", "student");
  const minho = await sim.createUser("minho@tutory.app", "박민호", "student");
  const yuna = await sim.createUser("yuna@tutory.app", "이유나", "student");

  const [masterProfile] = await sim.admin<{ role: string }>(
    "select role from profiles where id = $1",
    [master.id],
  );
  sim.equals(masterProfile?.role, "master", "관리자 계정이 master 역할로 생성된다");

  const wallets = await sim.admin<{ n: string }>("select count(*) as n from wallets");
  sim.equals(wallets[0]?.n, "3", "학생 3명에게만 지갑이 만들어진다");

  const catalogue = await sim.admin<{ n: string }>("select count(*) as n from teacher_profiles");
  sim.equals(catalogue[0]?.n, "2", "선생님 2명에게만 카탈로그 행이 만들어진다");

  // A second self-declared master is silently demoted.
  await sim.createUser("hacker@tutory.app", "사칭", "master");
  const masters = await sim.admin<{ n: string }>(
    "select count(*) as n from profiles where role = 'master'",
  );
  sim.equals(masters[0]?.n, "1", "관리자는 한 명만 존재할 수 있다");

  // A student cannot promote themselves.
  await sim.expectFailure(
    jisoo,
    "update profiles set role = 'master' where id = $1",
    [jisoo.id],
    "NOT_AUTHORIZED",
    "학생은 스스로 관리자가 될 수 없다",
  );

  return { master, emma, liam, jisoo, minho, yuna };
}

// ---------------------------------------------------------------------------
// Act 2 — teachers set up shop
// ---------------------------------------------------------------------------
export async function actTeacherSetup(sim: Sim, cast: Cast): Promise<void> {
  const { emma, liam, master } = cast;

  // A teacher must not be findable before publishing.
  await sim.as(
    emma,
    `update teacher_profiles
        set headline = $2, intro = $3, specialties = $4, years_experience = 10
      where id = $1`,
    [emma.id, "비즈니스 영어 · IELTS 8.5", "영국인 튜터입니다.", ["비즈니스", "IELTS"]],
  );

  const beforePublish = await sim.as<{ n: string }>(
    cast.jisoo,
    "select count(*) as n from teacher_profiles where is_published",
  );
  sim.equals(beforePublish[0]?.n, "0", "비공개 선생님은 학생 검색에 나오지 않는다");

  await sim.as(emma, "update teacher_profiles set is_published = true where id = $1", [emma.id]);
  await sim.as(
    liam,
    `update teacher_profiles
        set headline = $2, intro = $3, specialties = $4, years_experience = 4, is_published = true
      where id = $1`,
    [liam.id, "미국식 발음 교정", "발음 코치입니다.", ["발음 교정", "회화"]],
  );

  // Weekdays are UTC: Mon/Wed/Fri 00:00-04:00Z = 09:00-13:00 KST.
  for (const teacher of [emma, liam]) {
    await sim.as(
      teacher,
      `insert into teacher_availability (teacher_id, weekday, start_minute, end_minute)
       values ($1, 1, 0, 240), ($1, 3, 0, 240), ($1, 5, 0, 240)`,
      [teacher.id],
    );
  }

  const published = await sim.as<{ n: string }>(
    cast.jisoo,
    "select count(*) as n from teacher_profiles where is_published",
  );
  sim.equals(published[0]?.n, "2", "공개한 선생님 2명이 검색된다");

  // Teachers must not set their own pay.
  await sim.expectFailure(
    emma,
    "update teacher_profiles set payout_krw_per_hour = 29000 where id = $1",
    [emma.id],
    "NOT_AUTHORIZED",
    "선생님은 자신의 정산 단가를 바꿀 수 없다",
  );

  await sim.as(master, "update teacher_profiles set payout_krw_per_hour = 20000 where id = $1", [
    emma.id,
  ]);
  const [rate] = await sim.admin<{ payout_krw_per_hour: number }>(
    "select payout_krw_per_hour from teacher_profiles where id = $1",
    [emma.id],
  );
  sim.equals(rate?.payout_krw_per_hour, 20000, "관리자는 선생님 단가를 조정할 수 있다");
}

// ---------------------------------------------------------------------------
// Act 3 — a student pays and books
// ---------------------------------------------------------------------------
export async function actStudentBooking(
  sim: Sim,
  cast: Cast,
): Promise<{ jisooRequest: string; minhoRequest: string; startDate: string }> {
  const { jisoo, minho, emma, liam } = cast;
  const startDate = nextWeekday(1, 3); // a Monday at least 3 days out

  // Booking with an empty wallet must be refused, with a shortfall to act on.
  await sim.expectFailure(
    jisoo,
    "select submit_booking_request($1, 60, 4, $2, $3::jsonb, null)",
    [emma.id, startDate, JSON.stringify([MON_10_KST])],
    "INSUFFICIENT_CREDIT",
    "잔액 없이 수업을 신청할 수 없다",
  );

  // Top up 10 hours.
  const [order] = await sim.as<{ id: string; amount_krw: number; minutes: number }>(
    jisoo,
    "select * from create_topup_order(10, 'card', 'sim-jisoo-1')",
  );
  sim.equals(order?.amount_krw, 300_000, "10시간 충전은 300,000원이다");
  sim.equals(order?.minutes, 600, "10시간 충전은 600분을 준다");

  // Re-submitting the same key must not create a second order.
  const [again] = await sim.as<{ id: string }>(
    jisoo,
    "select * from create_topup_order(10, 'card', 'sim-jisoo-1')",
  );
  sim.equals(again?.id, order?.id, "같은 멱등키로는 주문이 중복 생성되지 않는다");

  await sim.admin("select confirm_topup_order($1, 'sim_pay_1', null, null)", [order!.id]);
  // A replayed webhook must not double-credit.
  await sim.admin("select confirm_topup_order($1, 'sim_pay_1', null, null)", [order!.id]);

  let wallet = await sim.wallet(jisoo.id);
  sim.equals(wallet.balance_minutes, 600, "결제 승인이 중복되어도 한 번만 충전된다");
  sim.equals(wallet.reserved_minutes, 0, "충전 직후에는 예약된 시간이 없다");

  // 주 2회 · 60분 · 4주 = 480분
  const [jisooRequest] = await sim.as<{ id: string; total_minutes: number; status: string }>(
    jisoo,
    "select * from submit_booking_request($1, 60, 4, $2, $3::jsonb, $4)",
    [emma.id, startDate, JSON.stringify([MON_10_KST, WED_10_KST]), "회의 영어 위주로 부탁드려요."],
  );
  sim.equals(jisooRequest?.total_minutes, 480, "주 2회 × 60분 × 4주 = 480분이 계산된다");
  sim.equals(jisooRequest?.status, "pending", "신청은 응답 대기 상태로 시작한다");

  wallet = await sim.wallet(jisoo.id);
  sim.equals(wallet.reserved_minutes, 480, "신청 시점에 수업시간이 예약(hold)된다");
  sim.equals(wallet.balance_minutes, 600, "신청만으로는 차감되지 않는다");

  // 45-minute lessons are not a thing.
  await sim.expectFailure(
    jisoo,
    "select submit_booking_request($1, 45, 1, $2, $3::jsonb, null)",
    [emma.id, startDate, JSON.stringify([FRI_10_KST])],
    "INVALID_DURATION",
    "45분 수업은 신청할 수 없다",
  );

  // Outside the teacher's declared hours.
  await sim.expectFailure(
    jisoo,
    "select submit_booking_request($1, 60, 1, $2, $3::jsonb, null)",
    [emma.id, startDate, JSON.stringify([{ weekday: 1, startMinute: 600 }])],
    "OUTSIDE_AVAILABILITY",
    "선생님 수업 가능 시간 밖은 신청할 수 없다",
  );

  // Overlaps a slot the student has already promised to another teacher.
  await sim.expectFailure(
    jisoo,
    "select submit_booking_request($1, 60, 1, $2, $3::jsonb, null)",
    [liam.id, startDate, JSON.stringify([MON_10_KST])],
    "SLOT_CONFLICT",
    "응답 대기 중인 신청과 겹치는 시간은 다시 신청할 수 없다",
  );

  // Only 120 minutes remain spendable (600 - 480).
  await sim.expectFailure(
    jisoo,
    "select submit_booking_request($1, 120, 2, $2, $3::jsonb, null)",
    [liam.id, startDate, JSON.stringify([FRI_10_KST])],
    "INSUFFICIENT_CREDIT",
    "예약된 시간은 다른 신청에 다시 쓸 수 없다",
  );

  // A second student books the same teacher at a different hour.
  const [minhoOrder] = await sim.as<{ id: string }>(
    minho,
    "select * from create_topup_order(4, 'naverpay', 'sim-minho-1')",
  );
  await sim.admin("select confirm_topup_order($1, 'sim_pay_2', null, null)", [minhoOrder!.id]);

  const [minhoRequest] = await sim.as<{ id: string; total_minutes: number }>(
    minho,
    "select * from submit_booking_request($1, 30, 4, $2, $3::jsonb, null)",
    [emma.id, startDate, JSON.stringify([MON_11_KST])],
  );
  sim.equals(minhoRequest?.total_minutes, 120, "주 1회 × 30분 × 4주 = 120분이 계산된다");

  // Following is implicit in booking.
  const follows = await sim.as<{ n: string }>(
    jisoo,
    "select count(*) as n from student_teachers where student_id = $1",
    [jisoo.id],
  );
  sim.equals(follows[0]?.n, "1", "수업을 신청하면 자동으로 내 선생님에 담긴다");

  return { jisooRequest: jisooRequest!.id, minhoRequest: minhoRequest!.id, startDate };
}

// ---------------------------------------------------------------------------
// Act 4 — the teacher answers
// ---------------------------------------------------------------------------
export async function actTeacherResponds(
  sim: Sim,
  cast: Cast,
  requests: { jisooRequest: string; minhoRequest: string },
): Promise<void> {
  const { emma, liam, jisoo, minho } = cast;

  // Another teacher must not be able to answer.
  await sim.expectFailure(
    liam,
    "select respond_to_booking_request($1, true, null)",
    [requests.jisooRequest],
    "NOT_AUTHORIZED",
    "다른 선생님이 남의 신청에 응답할 수 없다",
  );

  const inbox = await sim.as<{ n: string }>(
    emma,
    "select count(*) as n from booking_requests where status = 'pending'",
  );
  sim.equals(inbox[0]?.n, "2", "선생님 받은함에 신청 2건이 보인다");

  await sim.as(emma, "select respond_to_booking_request($1, true, $2)", [
    requests.jisooRequest,
    "좋습니다! 자료 준비할게요.",
  ]);

  const wallet = await sim.wallet(jisoo.id);
  sim.equals(wallet.balance_minutes, 120, "수락 시 480분이 차감된다");
  sim.equals(wallet.reserved_minutes, 0, "수락 후 예약분이 남지 않는다");

  const lessons = await sim.as<{ n: string }>(
    emma,
    "select count(*) as n from lessons where booking_request_id = $1",
    [requests.jisooRequest],
  );
  sim.equals(lessons[0]?.n, "8", "주 2회 × 4주 = 수업 8회가 생성된다");

  await sim.expectFailure(
    emma,
    "select respond_to_booking_request($1, true, null)",
    [requests.jisooRequest],
    "ILLEGAL_TRANSITION",
    "이미 응답한 신청에는 다시 응답할 수 없다",
  );

  // Declining returns the hold untouched.
  const before = await sim.wallet(minho.id);
  await sim.as(emma, "select respond_to_booking_request($1, false, $2)", [
    requests.minhoRequest,
    "해당 시간은 어렵습니다.",
  ]);
  const after = await sim.wallet(minho.id);
  sim.equals(after.reserved_minutes, 0, "거절하면 예약이 해제된다");
  sim.equals(after.balance_minutes, before.balance_minutes, "거절해도 잔액은 줄지 않는다");

  // The declined student rebooks elsewhere and is accepted.
  const startDate = nextWeekday(5, 3);
  const [rebooked] = await sim.as<{ id: string }>(
    minho,
    "select * from submit_booking_request($1, 60, 2, $2, $3::jsonb, null)",
    [liam.id, startDate, JSON.stringify([FRI_10_KST])],
  );
  await sim.as(liam, "select respond_to_booking_request($1, true, null)", [rebooked!.id]);
  const rebookedWallet = await sim.wallet(minho.id);
  sim.equals(rebookedWallet.balance_minutes, 120, "다른 선생님에게 재신청해 확정된다");
}

// ---------------------------------------------------------------------------
// Act 5 — a lesson actually happens
// ---------------------------------------------------------------------------
export async function actLesson(sim: Sim, cast: Cast): Promise<string> {
  const { emma, jisoo, yuna } = cast;

  const [lesson] = await sim.admin<{ id: string }>(
    `select id from lessons
      where student_id = $1 and teacher_id = $2 and status = 'scheduled'
      order by starts_at limit 1`,
    [jisoo.id, emma.id],
  );
  const lessonId = lesson!.id;

  // Too early to join.
  await sim.expectFailure(
    jisoo,
    "select start_lesson($1)",
    [lessonId],
    "ROOM_NOT_OPEN",
    "수업 10분 전이 되기 전에는 입장할 수 없다",
  );

  // Put it on the clock.
  await sim.moveLesson(lessonId, "now() - interval '2 minutes'");

  // A third party must never get in.
  await sim.expectFailure(
    yuna,
    "select start_lesson($1)",
    [lessonId],
    "NOT_AUTHORIZED",
    "수업 당사자가 아니면 입장할 수 없다",
  );

  const [started] = await sim.as<{ status: string }>(jisoo, "select * from start_lesson($1)", [
    lessonId,
  ]);
  sim.equals(started?.status, "live", "학생이 수업방을 연다");

  const [joined] = await sim.as<{ status: string }>(emma, "select * from start_lesson($1)", [
    lessonId,
  ]);
  sim.equals(joined?.status, "live", "선생님의 재입장은 오류가 아니다");

  // Chat: text, then a file.
  await sim.as(
    jisoo,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'text', $3)",
    [lessonId, jisoo.id, "안녕하세요 선생님!"],
  );
  await sim.as(
    emma,
    `insert into lesson_messages (lesson_id, sender_id, kind, attachment_path, attachment_name, attachment_mime, attachment_size)
     values ($1, $2, 'file', $3, 'worksheet.pdf', 'application/pdf', 20480)`,
    [lessonId, emma.id, `${lessonId}/worksheet.pdf`],
  );

  // Nobody may post as someone else, or read someone else's room.
  await sim.expectFailure(
    yuna,
    "insert into lesson_messages (lesson_id, sender_id, kind, body) values ($1, $2, 'text', 'spy')",
    [lessonId, yuna.id],
    "row-level security",
    "제3자는 수업 채팅에 글을 쓸 수 없다",
  );
  const spyRead = await sim.as<{ n: string }>(
    yuna,
    "select count(*) as n from lesson_messages where lesson_id = $1",
    [lessonId],
  );
  sim.equals(spyRead[0]?.n, "0", "제3자는 수업 채팅을 읽을 수 없다");

  // Live feedback lands mid-lesson.
  await sim.as(
    emma,
    `insert into lesson_feedback (lesson_id, teacher_id, kind, body, offset_seconds, quoted_text, corrected_text)
     values ($1, $2, 'live', $3, 320, $4, $5)`,
    [
      lessonId,
      emma.id,
      "관사가 필요합니다.",
      "I have 3 years experience",
      "I have 3 years of experience",
    ],
  );
  const seen = await sim.as<{ n: string }>(
    jisoo,
    "select count(*) as n from lesson_feedback where lesson_id = $1",
    [lessonId],
  );
  sim.equals(seen[0]?.n, "1", "학생은 실시간 피드백을 바로 볼 수 있다");

  await sim.expectFailure(
    jisoo,
    "insert into lesson_feedback (lesson_id, teacher_id, kind, body) values ($1, $2, 'live', 'fake')",
    [lessonId, emma.id],
    "row-level security",
    "학생은 피드백을 위조할 수 없다",
  );

  // Signalling is addressed, not broadcast.
  await sim.as(
    jisoo,
    "insert into webrtc_signals (lesson_id, sender_id, recipient_id, kind, payload) values ($1, $2, $3, 'offer', '{}'::jsonb)",
    [lessonId, jisoo.id, emma.id],
  );
  const senderSees = await sim.as<{ n: string }>(jisoo, "select count(*) as n from webrtc_signals");
  const peerSees = await sim.as<{ n: string }>(emma, "select count(*) as n from webrtc_signals");
  const strangerSees = await sim.as<{ n: string }>(yuna, "select count(*) as n from webrtc_signals");
  sim.equals(senderSees[0]?.n, "0", "보낸 사람은 자기 시그널을 다시 읽지 않는다");
  sim.equals(peerSees[0]?.n, "1", "상대방만 시그널을 받는다");
  sim.equals(strangerSees[0]?.n, "0", "제3자는 시그널을 볼 수 없다");

  // End the lesson.
  const [ended] = await sim.as<{ status: string; actual_minutes: number }>(
    emma,
    "select * from end_lesson($1)",
    [lessonId],
  );
  sim.equals(ended?.status, "completed", "선생님이 수업을 종료한다");
  sim.check(
    (ended?.actual_minutes ?? 0) >= 1 && (ended?.actual_minutes ?? 0) <= 60,
    "실제 진행 시간이 예약 시간을 넘지 않는다",
    `actual=${ended?.actual_minutes}`,
  );

  // Wrap-up and review.
  await sim.as(
    emma,
    `insert into lesson_feedback (lesson_id, teacher_id, kind, body, pronunciation, fluency, grammar, vocabulary, homework, new_vocabulary)
     values ($1, $2, 'summary', $3, 4, 3, 3, 4, $4, $5)`,
    [lessonId, emma.id, "관사에 집중해 보세요.", "문장 5개 만들어 오기", ["procurement", "stakeholder"]],
  );
  await sim.expectFailure(
    emma,
    "insert into lesson_feedback (lesson_id, teacher_id, kind, body) values ($1, $2, 'summary', 'dup')",
    [lessonId, emma.id],
    "lesson_feedback_one_summary_idx",
    "수업당 총평은 하나만 남길 수 있다",
  );

  await sim.as(
    jisoo,
    "insert into lesson_reviews (lesson_id, student_id, teacher_id, rating, comment) values ($1, $2, $3, 5, $4)",
    [lessonId, jisoo.id, emma.id, "설명이 명확해요!"],
  );
  const [rated] = await sim.admin<{ rating_avg: string; rating_count: number }>(
    "select rating_avg, rating_count from teacher_profiles where id = $1",
    [emma.id],
  );
  sim.equals(Number(rated?.rating_avg), 5, "후기가 선생님 평점에 반영된다");
  sim.equals(rated?.rating_count, 1, "후기 수가 집계된다");

  // The student can revisit everything afterwards.
  const recap = await sim.as<{ n: string }>(
    jisoo,
    "select count(*) as n from lesson_feedback where lesson_id = $1",
    [lessonId],
  );
  sim.equals(recap[0]?.n, "2", "학생은 교정과 총평을 모두 복습할 수 있다");

  const transcript = await sim.as<{ n: string }>(
    jisoo,
    "select count(*) as n from lesson_messages where lesson_id = $1 and kind <> 'system'",
    [lessonId],
  );
  sim.equals(transcript[0]?.n, "2", "수업 중 주고받은 자료가 그대로 남는다");

  return lessonId;
}

// ---------------------------------------------------------------------------
// Act 6 — cancellations and no-shows
// ---------------------------------------------------------------------------
export async function actCancellations(sim: Sim, cast: Cast): Promise<void> {
  const { emma, jisoo } = cast;

  async function nextScheduled(): Promise<string> {
    const [row] = await sim.admin<{ id: string }>(
      `select id from lessons
        where student_id = $1 and teacher_id = $2 and status = 'scheduled'
        order by starts_at limit 1`,
      [jisoo.id, emma.id],
    );
    return row!.id;
  }

  // Well outside the 12-hour window: full refund.
  let lessonId = await nextScheduled();
  await sim.moveLesson(lessonId, "now() + interval '5 days'");
  let before = await sim.wallet(jisoo.id);
  await sim.as(jisoo, "select cancel_lesson($1, $2)", [lessonId, "일정이 생겼습니다"]);
  let after = await sim.wallet(jisoo.id);
  sim.equals(after.balance_minutes - before.balance_minutes, 60, "12시간 전 취소는 전액 환불된다");

  // Inside the window: half, rounded up to a 30-minute block.
  lessonId = await nextScheduled();
  await sim.moveLesson(lessonId, "now() + interval '3 hours'");
  before = await sim.wallet(jisoo.id);
  await sim.as(jisoo, "select cancel_lesson($1, $2)", [lessonId, "급한 일"]);
  after = await sim.wallet(jisoo.id);
  sim.equals(after.balance_minutes - before.balance_minutes, 30, "12시간 이내 취소는 절반만 환불된다");

  // The teacher cancelling always refunds in full.
  lessonId = await nextScheduled();
  await sim.moveLesson(lessonId, "now() + interval '2 hours'");
  before = await sim.wallet(jisoo.id);
  await sim.as(emma, "select cancel_lesson($1, $2)", [lessonId, "개인 사정"]);
  after = await sim.wallet(jisoo.id);
  sim.equals(after.balance_minutes - before.balance_minutes, 60, "선생님 취소는 전액 환불된다");

  await sim.expectFailure(
    jisoo,
    "select cancel_lesson($1, null)",
    [lessonId],
    "ILLEGAL_TRANSITION",
    "취소된 수업을 다시 취소할 수 없다",
  );

  // A cancelled slot is free again.
  const [freed] = await sim.admin<{ starts_at: string; duration_minutes: number }>(
    "select starts_at, duration_minutes from lessons where id = $1",
    [lessonId],
  );
  const clash = await sim.admin<{ n: string }>(
    `select count(*) as n from lessons
      where teacher_id = $1 and status in ('scheduled','live')
        and tstzrange(starts_at, ends_at) && tstzrange($2::timestamptz, $2::timestamptz + make_interval(mins => $3))`,
    [emma.id, freed!.starts_at, freed!.duration_minutes],
  );
  sim.equals(clash[0]?.n, "0", "취소된 시간대는 다시 비어 있다");

  // No-show: the teacher held the slot, so the student is not refunded.
  const noShowId = await nextScheduled();
  await sim.moveLesson(noShowId, "now() - interval '30 minutes'");
  before = await sim.wallet(jisoo.id);
  await sim.as(emma, "select mark_no_show($1)", [noShowId]);
  after = await sim.wallet(jisoo.id);
  sim.equals(after.balance_minutes, before.balance_minutes, "노쇼는 환불되지 않는다");

  // Clients must never write lesson state by hand.
  await sim.expectFailure(
    jisoo,
    "update lessons set status = 'completed' where id = $1",
    [noShowId],
    "NOT_AUTHORIZED",
    "클라이언트가 수업 상태를 직접 바꿀 수 없다",
  );
}

// ---------------------------------------------------------------------------
// Act 7 — the master settles
// ---------------------------------------------------------------------------
export async function actSettlement(sim: Sim, cast: Cast): Promise<void> {
  const { master, emma, liam, jisoo } = cast;

  // Give Liam a taught lesson too, so settlement has two teachers to group.
  const [liamLesson] = await sim.admin<{ id: string }>(
    "select id from lessons where teacher_id = $1 and status = 'scheduled' order by starts_at limit 1",
    [liam.id],
  );
  if (liamLesson) {
    await sim.moveLesson(liamLesson.id, "now() - interval '5 minutes'");
    const [student] = await sim.admin<{ student_id: string }>(
      "select student_id from lessons where id = $1",
      [liamLesson.id],
    );
    await sim.as({ ...cast.minho, id: student!.student_id }, "select start_lesson($1)", [
      liamLesson.id,
    ]);
    await sim.as(liam, "select end_lesson($1)", [liamLesson.id]);
  }

  await sim.expectFailure(
    jisoo,
    "select generate_payouts($1, $2)",
    ["2000-01-01", "2100-01-01"],
    "NOT_AUTHORIZED",
    "학생은 정산을 실행할 수 없다",
  );
  await sim.expectFailure(
    emma,
    "select generate_payouts($1, $2)",
    ["2000-01-01", "2100-01-01"],
    "NOT_AUTHORIZED",
    "선생님도 정산을 실행할 수 없다",
  );

  const payouts = await sim.as<{
    id: string;
    teacher_id: string;
    billable_minutes: number;
    amount_krw: number;
    gross_revenue_krw: number;
    platform_margin_krw: number;
    payout_krw_per_hour: number;
  }>(master, "select * from generate_payouts($1, $2)", ["2000-01-01", "2100-01-01"]);

  sim.check(payouts.length >= 1, "관리자가 정산 내역을 생성한다", `${payouts.length}건`);

  for (const payout of payouts) {
    const expected = Math.round((payout.billable_minutes / 60) * payout.payout_krw_per_hour);
    sim.equals(payout.amount_krw, expected, `정산액이 시간 × 단가와 일치한다 (${payout.teacher_id.slice(0, 8)})`);
    sim.equals(
      payout.platform_margin_krw,
      payout.gross_revenue_krw - payout.amount_krw,
      "마진은 매출에서 정산액을 뺀 값이다",
    );
  }

  const emmaPayout = payouts.find((p) => p.teacher_id === emma.id);
  sim.check(Boolean(emmaPayout), "수업을 진행한 선생님의 정산이 생성된다");
  if (emmaPayout) {
    sim.equals(emmaPayout.payout_krw_per_hour, 20000, "관리자가 조정한 단가가 정산에 반영된다");
  }

  // Re-running must not pay twice.
  const rerun = await sim.as(master, "select * from generate_payouts($1, $2)", [
    "2000-01-01",
    "2100-01-01",
  ]);
  sim.equals(rerun.length, 0, "같은 기간을 다시 정산해도 중복 지급되지 않는다");

  if (emmaPayout) {
    const [paid] = await sim.as<{ status: string }>(
      master,
      "select * from set_payout_status($1, 'paid')",
      [emmaPayout.id],
    );
    sim.equals(paid?.status, "paid", "관리자가 지급 완료로 표시한다");
  }

  // A teacher sees only their own payout.
  const emmaSees = await sim.as<{ n: string }>(emma, "select count(*) as n from payouts");
  sim.equals(emmaSees[0]?.n, "1", "선생님은 자신의 정산만 볼 수 있다");
}

// ---------------------------------------------------------------------------
// Act 8 — expiry sweep
// ---------------------------------------------------------------------------
export async function actExpiry(sim: Sim, cast: Cast): Promise<void> {
  const { yuna, emma } = cast;

  const [order] = await sim.as<{ id: string }>(
    yuna,
    "select * from create_topup_order(2, 'kakaopay', 'sim-yuna-1')",
  );
  await sim.admin("select confirm_topup_order($1, 'sim_pay_3', null, null)", [order!.id]);

  const startDate = nextWeekday(3, 3);
  const [request] = await sim.as<{ id: string }>(
    yuna,
    "select * from submit_booking_request($1, 60, 1, $2, $3::jsonb, null)",
    [emma.id, startDate, JSON.stringify([{ weekday: 3, startMinute: 180 }])],
  );

  let wallet = await sim.wallet(yuna.id);
  sim.equals(wallet.reserved_minutes, 60, "응답을 기다리는 동안 시간이 예약된다");

  await sim.admin("update booking_requests set expires_at = now() - interval '1 minute' where id = $1", [
    request!.id,
  ]);
  const [swept] = await sim.admin<{ expire_booking_requests: number }>(
    "select expire_booking_requests()",
  );
  sim.equals(swept?.expire_booking_requests, 1, "만료 스윕이 기한 지난 신청을 처리한다");

  wallet = await sim.wallet(yuna.id);
  sim.equals(wallet.reserved_minutes, 0, "만료되면 예약이 반환된다");
  sim.equals(wallet.balance_minutes, 120, "만료로 잔액이 사라지지 않는다");

  await sim.expectFailure(
    emma,
    "select respond_to_booking_request($1, true, null)",
    [request!.id],
    "ILLEGAL_TRANSITION",
    "만료된 신청은 수락할 수 없다",
  );
}

// ---------------------------------------------------------------------------
// Act 9 — invariants that must hold no matter what happened above
// ---------------------------------------------------------------------------
export async function actInvariants(sim: Sim): Promise<void> {
  const drift = await sim.admin<{ n: string }>(`
    select count(*) as n from wallets w
     where w.balance_minutes <> coalesce(
             (select sum(delta_minutes) from credit_ledger l where l.student_id = w.student_id), 0)
        or w.reserved_minutes <> coalesce(
             (select sum(delta_reserved_minutes) from credit_ledger l where l.student_id = w.student_id), 0)
  `);
  sim.equals(drift[0]?.n, "0", "[불변식] 모든 지갑이 원장 합계와 일치한다");

  const negative = await sim.admin<{ n: string }>(
    "select count(*) as n from wallets where balance_minutes < 0 or reserved_minutes < 0 or reserved_minutes > balance_minutes",
  );
  sim.equals(negative[0]?.n, "0", "[불변식] 잔액도 예약분도 음수가 되지 않는다");

  const overlaps = await sim.admin<{ n: string }>(`
    select count(*) as n
      from lessons a join lessons b
        on a.id < b.id
       and a.status in ('scheduled','live') and b.status in ('scheduled','live')
       and (a.teacher_id = b.teacher_id or a.student_id = b.student_id)
       and tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)
  `);
  sim.equals(overlaps[0]?.n, "0", "[불변식] 같은 사람의 수업이 겹치지 않는다");

  const doubleSettled = await sim.admin<{ n: string }>(`
    select count(*) as n from (
      select lesson_id from payout_lessons group by lesson_id having count(*) > 1
    ) x
  `);
  sim.equals(doubleSettled[0]?.n, "0", "[불변식] 한 수업은 한 번만 정산된다");

  const unbilled = await sim.admin<{ n: string }>(`
    select count(*) as n from payout_lessons pl
      join lessons l on l.id = pl.lesson_id
     where l.status not in ('completed', 'no_show')
  `);
  sim.equals(unbilled[0]?.n, "0", "[불변식] 완료·노쇼가 아닌 수업은 정산되지 않는다");

  const overRefund = await sim.admin<{ n: string }>(
    "select count(*) as n from lessons where refunded_minutes > duration_minutes",
  );
  sim.equals(overRefund[0]?.n, "0", "[불변식] 환불이 수업 시간을 초과하지 않는다");

  const overRun = await sim.admin<{ n: string }>(
    "select count(*) as n from lessons where actual_minutes > duration_minutes",
  );
  sim.equals(overRun[0]?.n, "0", "[불변식] 정산 대상 시간이 예약 시간을 넘지 않는다");

  const orphanCredit = await sim.admin<{ n: string }>(
    "select count(*) as n from credit_ledger where reason = 'topup' and payment_order_id is null",
  );
  sim.equals(orphanCredit[0]?.n, "0", "[불변식] 충전은 반드시 결제 주문에 연결된다");

  const unpaidCredit = await sim.admin<{ n: string }>(`
    select count(*) as n from credit_ledger l
      join payment_orders o on o.id = l.payment_order_id
     where l.reason = 'topup' and o.status <> 'paid'
  `);
  sim.equals(unpaidCredit[0]?.n, "0", "[불변식] 결제되지 않은 주문으로 충전되지 않는다");

  const grossVsPayout = await sim.admin<{ over: string }>(`
    select count(*) as over from payouts where amount_krw > gross_revenue_krw
  `);
  sim.equals(grossVsPayout[0]?.over, "0", "[불변식] 정산액이 수업 매출을 초과하지 않는다");
}
