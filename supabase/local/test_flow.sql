-- End-to-end exercise of the Tutory backend against a plain PostgreSQL instance.
-- Runs as the `authenticated` role with auth.uid() faked per statement, so every
-- assertion below passes through the same RLS policies the real app hits.
\set ON_ERROR_STOP on
\timing off

create or replace function t_login(p_user uuid) returns void
language sql volatile as $$
  select set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
$$;

create or replace function t_ok(p_cond boolean, p_label text) returns void
language plpgsql as $$
begin
  if p_cond then
    raise notice 'ok   %', p_label;
  else
    raise exception 'FAIL %', p_label;
  end if;
end;
$$;

-- Runs `p_sql` and asserts it fails with a message containing `p_expect`.
create or replace function t_raises(p_sql text, p_expect text, p_label text) returns void
language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    raise exception 'FAIL % (expected an error, none raised)', p_label;
  exception
    when others then
      v_msg := sqlerrm;
      if v_msg like 'FAIL %' then raise; end if;
      if position(p_expect in v_msg) = 0 then
        raise exception 'FAIL % (expected "%", got "%")', p_label, p_expect, v_msg;
      end if;
      raise notice 'ok   % [%]', p_label, p_expect;
  end;
end;
$$;

-- Reads past RLS so an assertion can look at another user's rows.
create or replace function t_notified(p_user uuid, p_kind text) returns boolean
language sql stable security definer as $$
  select exists (select 1 from notifications where user_id = p_user and kind = p_kind);
$$;

create or replace function t_wallet(p_student uuid) returns wallets
language sql stable security definer as $$
  select * from wallets where student_id = p_student;
$$;

create or replace function t_num(p_sql text) returns numeric
language plpgsql stable security definer as $$
declare v numeric;
begin execute p_sql into v; return v; end;
$$;

do $$
declare
  v_master uuid; v_teacher uuid; v_teacher2 uuid; v_student uuid; v_student2 uuid;
  v_order payment_orders;
  v_req booking_requests;
  v_req2 booking_requests;
  v_wallet wallets;
  v_lesson lessons;
  v_lesson_id uuid;
  v_msg_id uuid;
  v_payout payouts;
  v_n int;
  v_monday date;
begin
  set local role postgres;

  -- Start clean so the file can be run twice against the same database.
  truncate auth.users cascade;
  truncate payouts, payout_lessons, credit_ledger, payment_orders,
           webrtc_signals, notifications restart identity cascade;

  -- =========================================================================
  -- 1. Sign-up creates the right shape of account
  -- =========================================================================
  insert into auth.users (email, raw_user_meta_data)
  values ('master@tutory.app', '{"role":"master","full_name":"주인장"}') returning id into v_master;
  insert into auth.users (email, raw_user_meta_data)
  values ('emma@tutory.app', '{"role":"teacher","full_name":"Emma Clark"}') returning id into v_teacher;
  insert into auth.users (email, raw_user_meta_data)
  values ('liam@tutory.app', '{"role":"teacher","full_name":"Liam Ford"}') returning id into v_teacher2;
  insert into auth.users (email, raw_user_meta_data)
  values ('jisoo@tutory.app', '{"role":"student","full_name":"김지수"}') returning id into v_student;
  insert into auth.users (email, raw_user_meta_data)
  values ('minho@tutory.app', '{"role":"student","full_name":"박민호"}') returning id into v_student2;

  perform t_ok((select role from profiles where id = v_master) = 'master', 'master profile created');
  perform t_ok((select role from profiles where id = v_teacher) = 'teacher', 'teacher profile created');
  perform t_ok(exists (select 1 from teacher_profiles where id = v_teacher), 'teacher catalogue row created');
  perform t_ok(exists (select 1 from wallets where student_id = v_student), 'student wallet created');
  perform t_ok(not exists (select 1 from wallets where student_id = v_teacher), 'teachers get no wallet');

  -- A second self-declared master is silently demoted to student.
  insert into auth.users (email, raw_user_meta_data)
  values ('impostor@tutory.app', '{"role":"master","full_name":"impostor"}');
  perform t_ok(
    (select count(*) from profiles where role = 'master') = 1,
    'only one master can exist'
  );

  -- =========================================================================
  -- 2. Teacher sets up shop
  -- =========================================================================
  set local role authenticated;
  perform t_login(v_teacher);
  update teacher_profiles
     set headline = '비즈니스 영어 · IELTS 8.5',
         intro = '10년 경력의 영국인 튜터입니다.',
         specialties = array['비즈니스', 'IELTS', '회화'],
         years_experience = 10,
         is_published = true
   where id = v_teacher;
  perform t_ok((select is_published from teacher_profiles where id = v_teacher), 'teacher published');

  -- Weekday 1 (Mon) and 3 (Wed), 09:00–13:00 UTC.
  insert into teacher_availability (teacher_id, weekday, start_minute, end_minute)
  values (v_teacher, 1, 540, 780), (v_teacher, 3, 540, 780);

  perform t_raises(
    format('update teacher_profiles set payout_krw_per_hour = 29000 where id = %L', v_teacher),
    'NOT_AUTHORIZED', 'teacher cannot set their own payout rate');

  perform t_login(v_student);
  perform t_raises(
    format('update profiles set role = ''master'' where id = %L', v_student),
    'NOT_AUTHORIZED', 'student cannot promote themselves');

  set local role postgres;
  perform t_login(v_teacher2);
  set local role authenticated;
  update teacher_profiles set is_published = true, headline = '미국식 발음 교정' where id = v_teacher2;
  insert into teacher_availability (teacher_id, weekday, start_minute, end_minute)
  values (v_teacher2, 1, 540, 780);

  -- =========================================================================
  -- 3. Booking is refused without credit
  -- =========================================================================
  -- Next Monday, so the plan is always in the future regardless of when this runs.
  v_monday := (current_date + ((8 - extract(dow from current_date)::int) % 7 + 7))::date;

  perform t_login(v_student);
  perform t_raises(
    format('select submit_booking_request(%L, 60, 2, %L, ''[{"weekday":1,"startMinute":600}]''::jsonb, null)',
           v_teacher, v_monday),
    'INSUFFICIENT_CREDIT', 'booking without credit is refused');

  -- =========================================================================
  -- 4. Top-up
  -- =========================================================================
  v_order := create_topup_order(10, 'card', 'test-key-1');
  perform t_ok(v_order.amount_krw = 300000, 'ten hours costs 300,000 KRW');
  perform t_ok(v_order.minutes = 600, 'ten hours grants 600 minutes');
  perform t_ok(v_order.status = 'pending', 'order starts pending');

  -- Same idempotency key returns the same order rather than a second charge.
  perform t_ok((create_topup_order(10, 'card', 'test-key-1')).id = v_order.id, 'top-up order is idempotent');

  set local role postgres;
  perform confirm_topup_order(v_order.id, 'pay_test_1', null, null);
  -- Replaying the confirmation must not double-credit.
  perform confirm_topup_order(v_order.id, 'pay_test_1', null, null);
  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.balance_minutes = 600, 'confirmed top-up credits exactly once');
  perform t_ok(v_wallet.reserved_minutes = 0, 'nothing held yet');

  -- =========================================================================
  -- 5. Booking request holds credit
  -- =========================================================================
  set local role authenticated;
  perform t_login(v_student);
  v_req := submit_booking_request(
    v_teacher, 60, 2, v_monday,
    '[{"weekday":1,"startMinute":600},{"weekday":3,"startMinute":600}]'::jsonb,
    '비즈니스 회화 위주로 부탁드립니다.');

  perform t_ok(v_req.total_minutes = 240, '2 sessions x 60min x 2 weeks = 240 minutes');
  perform t_ok(v_req.status = 'pending', 'request starts pending');
  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.balance_minutes = 600 and v_wallet.reserved_minutes = 240, 'submission holds credit');
  perform t_ok(exists (select 1 from student_teachers where student_id = v_student and teacher_id = v_teacher),
               'booking follows the teacher');
  perform t_ok(t_notified(v_teacher, 'booking_request'), 'teacher notified of the request');

  -- Outside the declared window.
  perform t_raises(
    format('select submit_booking_request(%L, 60, 1, %L, ''[{"weekday":1,"startMinute":1200}]''::jsonb, null)',
           v_teacher, v_monday),
    'OUTSIDE_AVAILABILITY', 'slot outside the teacher''s hours is refused');

  -- 45 minutes is not a legal length.
  perform t_raises(
    format('select submit_booking_request(%L, 45, 1, %L, ''[{"weekday":1,"startMinute":600}]''::jsonb, null)',
           v_teacher, v_monday),
    'INVALID_DURATION', '45-minute lessons are refused');

  -- Overlaps a request already awaiting an answer.
  perform t_raises(
    format('select submit_booking_request(%L, 60, 1, %L, ''[{"weekday":1,"startMinute":630}]''::jsonb, null)',
           v_teacher2, v_monday),
    'SLOT_CONFLICT', 'overlap with a pending request is refused');

  -- A second, non-overlapping request eats into the remaining 360 minutes.
  v_req2 := submit_booking_request(
    v_teacher2, 60, 3, v_monday, '[{"weekday":1,"startMinute":720}]'::jsonb, null);
  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.reserved_minutes = 420, 'both holds are counted');

  -- 600 - 420 = 180 left; a 240-minute plan cannot fit.
  perform t_raises(
    format('select submit_booking_request(%L, 120, 2, %L, ''[{"weekday":3,"startMinute":660}]''::jsonb, null)',
           v_teacher, v_monday),
    'INSUFFICIENT_CREDIT', 'held minutes cannot be promised twice');

  -- =========================================================================
  -- 6. Teacher responds
  -- =========================================================================
  perform t_login(v_student2);
  perform t_raises(
    format('select respond_to_booking_request(%L, true, null)', v_req.id),
    'NOT_AUTHORIZED', 'a stranger cannot answer a request');

  perform t_login(v_teacher);
  v_req := respond_to_booking_request(v_req.id, true, '좋습니다! 자료 준비해둘게요.');
  perform t_ok(v_req.status = 'accepted', 'request accepted');

  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.balance_minutes = 360, 'accepted minutes are spent');
  perform t_ok(v_wallet.reserved_minutes = 180, 'only the other hold remains');

  select count(*) into v_n from lessons where booking_request_id = v_req.id;
  perform t_ok(v_n = 4, 'accepting created 4 lessons');
  perform t_ok((select count(distinct starts_at) from lessons where booking_request_id = v_req.id) = 4,
               'lessons are at 4 distinct times');

  perform t_raises(
    format('select respond_to_booking_request(%L, true, null)', v_req.id),
    'ILLEGAL_TRANSITION', 'a request cannot be answered twice');

  -- Declining returns the hold.
  perform t_login(v_teacher2);
  perform respond_to_booking_request(v_req2.id, false, '해당 시간은 어렵습니다.');
  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.reserved_minutes = 0, 'decline releases the hold');
  perform t_ok(v_wallet.balance_minutes = 360, 'decline does not spend credit');

  -- =========================================================================
  -- 7. RLS: students are sealed off from each other
  -- =========================================================================
  perform t_login(v_student2);
  perform t_ok((select count(*) from wallets) = 1, 'a student sees only their own wallet');
  perform t_ok((select count(*) from lessons) = 0, 'a student sees only their own lessons');
  perform t_ok((select count(*) from credit_ledger) = 0, 'a student sees only their own ledger');
  perform t_ok((select count(*) from payment_orders) = 0, 'a student sees only their own orders');

  perform t_login(v_teacher);
  perform t_ok((select count(*) from lessons) = 4, 'a teacher sees their own lessons');

  perform t_login(v_master);
  perform t_ok((select count(*) from lessons) = 4, 'the master sees everything');
  perform t_ok((select count(*) from wallets) >= 2, 'the master sees every wallet');

  -- =========================================================================
  -- 8. The classroom
  -- =========================================================================
  -- Put one lesson on the clock right now so the room is open.
  set local role postgres;
  select id into v_lesson_id from lessons where booking_request_id = v_req.id order by starts_at limit 1;
  update lessons set starts_at = now() - interval '2 minutes' where id = v_lesson_id;

  set local role authenticated;
  perform t_login(v_student2);
  perform t_raises(
    format('select start_lesson(%L)', v_lesson_id),
    'NOT_AUTHORIZED', 'a stranger cannot open the room');

  perform t_login(v_student);
  v_lesson := start_lesson(v_lesson_id);
  perform t_ok(v_lesson.status = 'live', 'student opened the room');
  -- The teacher joining an already-live lesson is a no-op, not an error.
  perform t_login(v_teacher);
  perform t_ok((start_lesson(v_lesson_id)).status = 'live', 'second join is idempotent');

  -- A lesson far in the future stays shut.
  perform t_raises(
    format('select start_lesson(%L)',
           (select id from lessons where booking_request_id = v_req.id order by starts_at desc limit 1)),
    'ROOM_NOT_OPEN', 'the room opens only 10 minutes before the start');

  -- Chat
  perform t_login(v_student);
  insert into lesson_messages (lesson_id, sender_id, kind, body)
  values (v_lesson_id, v_student, 'text', '안녕하세요 선생님!') returning id into v_msg_id;
  perform t_login(v_teacher);
  insert into lesson_messages (lesson_id, sender_id, kind, body)
  values (v_lesson_id, v_teacher, 'text', 'Hi Jisoo! Ready?');
  insert into lesson_messages (lesson_id, sender_id, kind, attachment_path, attachment_name, attachment_mime, attachment_size)
  values (v_lesson_id, v_teacher, 'file', v_lesson_id || '/worksheet.pdf', 'worksheet.pdf', 'application/pdf', 12345);
  insert into message_reactions (message_id, user_id, emoji) values (v_msg_id, v_teacher, '👍');
  insert into message_receipts (message_id, user_id) values (v_msg_id, v_teacher);

  perform t_ok((select count(*) from lesson_messages where lesson_id = v_lesson_id and kind <> 'system') = 3,
               'chat carries text and attachments');

  perform t_raises(
    format('insert into lesson_messages (lesson_id, sender_id, kind, body) values (%L, %L, ''text'', ''hi'')',
           v_lesson_id, v_student),
    'row-level security', 'a message cannot be sent on someone else''s behalf');

  perform t_login(v_student2);
  perform t_ok((select count(*) from lesson_messages) = 0, 'a stranger cannot read the chat');
  perform t_raises(
    format('insert into lesson_messages (lesson_id, sender_id, kind, body) values (%L, %L, ''text'', ''spy'')',
           v_lesson_id, v_student2),
    'row-level security', 'a stranger cannot post into the chat');

  -- Live feedback during the lesson, then a wrap-up
  perform t_login(v_teacher);
  insert into lesson_feedback (lesson_id, teacher_id, kind, body, offset_seconds, quoted_text, corrected_text)
  values (v_lesson_id, v_teacher, 'live', '"I have 3 years experience" → 관사가 필요해요.', 320,
          'I have 3 years experience', 'I have 3 years of experience');
  insert into lesson_feedback (lesson_id, teacher_id, kind, body, pronunciation, fluency, grammar, vocabulary, homework, new_vocabulary)
  values (v_lesson_id, v_teacher, 'summary', '전반적으로 좋았습니다. 관사에 집중해 보세요.',
          4, 3, 3, 4, 'Write 5 sentences using "of".', array['procurement', 'stakeholder']);

  perform t_raises(
    format($q$insert into lesson_feedback (lesson_id, teacher_id, kind, body) values (%L, %L, 'summary', 'dup')$q$,
           v_lesson_id, v_teacher),
    'lesson_feedback_one_summary_idx', 'only one wrap-up per lesson');

  perform t_login(v_student);
  perform t_ok((select count(*) from lesson_feedback where lesson_id = v_lesson_id) = 2,
               'the student can read their feedback');
  perform t_raises(
    format($q$insert into lesson_feedback (lesson_id, teacher_id, kind, body) values (%L, %L, 'live', 'fake')$q$,
           v_lesson_id, v_teacher),
    'row-level security', 'a student cannot write feedback');

  -- Signalling is addressed, not broadcast
  insert into webrtc_signals (lesson_id, sender_id, recipient_id, kind, payload)
  values (v_lesson_id, v_student, v_teacher, 'offer', '{"sdp":"v=0..."}');
  perform t_ok((select count(*) from webrtc_signals) = 0, 'the sender does not see their own signal');
  perform t_login(v_teacher);
  perform t_ok((select count(*) from webrtc_signals) = 1, 'the recipient sees the signal');
  perform t_login(v_student2);
  perform t_ok((select count(*) from webrtc_signals) = 0, 'a stranger sees no signals');

  -- =========================================================================
  -- 9. Ending the lesson
  -- =========================================================================
  perform t_login(v_teacher);
  v_lesson := end_lesson(v_lesson_id);
  perform t_ok(v_lesson.status = 'completed', 'lesson completed');
  perform t_ok(v_lesson.actual_minutes between 1 and 60, 'actual minutes recorded and capped');
  perform t_ok((select lessons_taught from teacher_profiles where id = v_teacher) = 1, 'taught counter incremented');

  perform t_login(v_student);
  insert into lesson_reviews (lesson_id, student_id, teacher_id, rating, comment)
  values (v_lesson_id, v_student, v_teacher, 5, '설명이 정말 명확해요!');
  perform t_ok((select rating_avg from teacher_profiles where id = v_teacher) = 5.00, 'rating cached on the teacher');
  perform t_ok((select rating_count from teacher_profiles where id = v_teacher) = 1, 'rating count cached');

  -- =========================================================================
  -- 10. Cancellation policy
  -- =========================================================================
  set local role postgres;
  -- One lesson comfortably in the future, one inside the 12-hour window.
  update lessons set starts_at = now() + interval '5 days'
   where id = (select id from lessons where booking_request_id = v_req.id and status = 'scheduled' order by starts_at limit 1);

  set local role authenticated;
  perform t_login(v_student);
  select id into v_lesson_id from lessons
   where booking_request_id = v_req.id and status = 'scheduled' order by starts_at limit 1;
  perform cancel_lesson(v_lesson_id, '일정이 생겼습니다');
  perform t_ok((select refunded_minutes from lessons where id = v_lesson_id) = 60, 'early cancel refunds in full');
  v_wallet := t_wallet(v_student);
  perform t_ok(v_wallet.balance_minutes = 420, 'refund lands in the wallet');

  set local role postgres;
  update lessons set starts_at = now() + interval '3 hours'
   where id = (select id from lessons where booking_request_id = v_req.id and status = 'scheduled' order by starts_at limit 1);

  set local role authenticated;
  perform t_login(v_student);
  select id into v_lesson_id from lessons
   where booking_request_id = v_req.id and status = 'scheduled' order by starts_at limit 1;
  perform cancel_lesson(v_lesson_id, '급한 일');
  perform t_ok((select refunded_minutes from lessons where id = v_lesson_id) = 30, 'late cancel refunds half');

  -- The teacher cancelling always refunds the student in full.
  perform t_login(v_teacher);
  select id into v_lesson_id from lessons
   where booking_request_id = v_req.id and status = 'scheduled' order by starts_at limit 1;
  perform cancel_lesson(v_lesson_id, '개인 사정');
  perform t_ok((select status from lessons where id = v_lesson_id) = 'canceled_by_teacher', 'teacher cancel recorded');
  perform t_ok((select refunded_minutes from lessons where id = v_lesson_id) = 60, 'teacher cancel refunds in full');

  perform t_raises(
    format('select cancel_lesson(%L, null)', v_lesson_id),
    'ILLEGAL_TRANSITION', 'a cancelled lesson cannot be cancelled again');

  -- A client cannot rewrite lesson state directly.
  perform t_login(v_student);
  perform t_raises(
    format($q$update lessons set status = 'completed' where id = %L$q$, v_lesson_id),
    'NOT_AUTHORIZED', 'clients cannot write lesson status directly');

  -- =========================================================================
  -- 11. Settlement
  -- =========================================================================
  perform t_login(v_student);
  perform t_raises(
    format('select generate_payouts(%L, %L)', current_date - 40, current_date + 1),
    'NOT_AUTHORIZED', 'only the master can settle');

  perform t_login(v_master);
  select * into v_payout from generate_payouts(current_date - 40, current_date + 1) limit 1;
  perform t_ok(v_payout.teacher_id = v_teacher, 'payout is for the teacher who taught');
  perform t_ok(v_payout.lesson_count = 1, 'one billable lesson');
  perform t_ok(v_payout.payout_krw_per_hour = 18000, 'default payout rate applied');
  perform t_ok(v_payout.amount_krw = round(v_payout.billable_minutes / 60.0 * 18000)::int, 'payout maths');
  perform t_ok(v_payout.gross_revenue_krw = round(v_payout.billable_minutes / 60.0 * 30000)::int, 'gross maths');
  perform t_ok(v_payout.platform_margin_krw = v_payout.gross_revenue_krw - v_payout.amount_krw, 'margin maths');

  -- Re-running must not pay for the same lesson twice.
  select count(*) into v_n from generate_payouts(current_date - 40, current_date + 1);
  perform t_ok(v_n = 0, 'a lesson is never settled twice');

  perform t_ok((set_payout_status(v_payout.id, 'paid')).status = 'paid', 'master can mark a payout paid');

  perform t_login(v_teacher);
  perform t_ok((select count(*) from payouts) = 1, 'a teacher sees their own payout');
  perform t_login(v_teacher2);
  perform t_ok((select count(*) from payouts) = 0, 'a teacher cannot see another teacher''s payout');

  -- =========================================================================
  -- 12. Expiry sweeps holds back
  -- =========================================================================
  set local role authenticated;
  perform t_login(v_student2);
  v_order := create_topup_order(2, 'naverpay', 'key-s2');
  set local role postgres;
  perform confirm_topup_order(v_order.id, null, null, null);

  set local role authenticated;
  perform t_login(v_student2);
  v_req2 := submit_booking_request(v_teacher, 60, 1, v_monday, '[{"weekday":3,"startMinute":660}]'::jsonb, null);
  perform t_ok((select reserved_minutes from wallets where student_id = v_student2) = 60, 'second student holds credit');

  set local role postgres;
  update booking_requests set expires_at = now() - interval '1 minute' where id = v_req2.id;
  perform t_ok(expire_booking_requests() = 1, 'expiry sweep processed one request');
  perform t_ok((select status from booking_requests where id = v_req2.id) = 'expired', 'request marked expired');
  perform t_ok((select reserved_minutes from wallets where student_id = v_student2) = 0, 'expiry returns the hold');
  perform t_ok((select balance_minutes from wallets where student_id = v_student2) = 120, 'expiry does not burn credit');

  -- =========================================================================
  -- 13. The ledger balances
  -- =========================================================================
  perform t_ok(
    t_num(format('select sum(delta_minutes) from credit_ledger where student_id = %L', v_student))
      = (t_wallet(v_student)).balance_minutes,
    'ledger sums to the wallet balance');
  perform t_ok(
    t_num(format('select sum(delta_reserved_minutes) from credit_ledger where student_id = %L', v_student))
      = (t_wallet(v_student)).reserved_minutes,
    'ledger sums to the held minutes');

  raise notice '';
  raise notice 'ALL BACKEND CHECKS PASSED';
end;
$$;
