-- Demo data for Tutory.
--
-- Creates one master, two teachers and three students with a realistic history:
-- availability, a settled month of lessons, feedback, reviews and one booking
-- waiting on each side. Safe to run repeatedly — it clears its own rows first.
--
--   psql "$DATABASE_URL" -f supabase/seed.sql
--
-- On a real Supabase project the auth.users rows are created by the auth
-- service, so sign the accounts up through the app first and this file will
-- match them by email instead of inserting.

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------
create or replace function seed_user(
  p_email text, p_name text, p_role user_role, p_timezone text
) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where email = p_email;
  if v_id is null then
    insert into auth.users (email, raw_user_meta_data)
    values (
      p_email,
      jsonb_build_object('role', p_role::text, 'full_name', p_name, 'timezone', p_timezone)
    )
    returning id into v_id;
  end if;

  -- The sign-up trigger demotes a second master; force the role for the demo.
  update profiles set role = p_role, full_name = p_name, timezone = p_timezone where id = v_id;
  if p_role = 'teacher' then
    insert into teacher_profiles (id) values (v_id) on conflict (id) do nothing;
  elsif p_role = 'student' then
    insert into wallets (student_id) values (v_id) on conflict (student_id) do nothing;
  end if;
  return v_id;
end;
$$;

do $$
declare
  v_master uuid; v_emma uuid; v_liam uuid;
  v_jisoo uuid; v_minho uuid; v_yuna uuid;
  v_request uuid; v_lesson uuid; v_order uuid;
  v_monday date; v_week int;
begin
  v_master := seed_user('master@tutory.app', '주인장', 'master', 'Asia/Seoul');
  v_emma   := seed_user('emma@tutory.app',   'Emma Clark', 'teacher', 'Europe/London');
  v_liam   := seed_user('liam@tutory.app',   'Liam Ford',  'teacher', 'America/New_York');
  v_jisoo  := seed_user('jisoo@tutory.app',  '김지수', 'student', 'Asia/Seoul');
  v_minho  := seed_user('minho@tutory.app',  '박민호', 'student', 'Asia/Seoul');
  v_yuna   := seed_user('yuna@tutory.app',   '이유나', 'student', 'Asia/Seoul');

  -- Clear anything this script created before, so it can be re-run.
  delete from lessons where student_id in (v_jisoo, v_minho, v_yuna);
  delete from booking_requests where student_id in (v_jisoo, v_minho, v_yuna);
  delete from payouts where teacher_id in (v_emma, v_liam);
  delete from credit_ledger where student_id in (v_jisoo, v_minho, v_yuna);
  delete from payment_orders where student_id in (v_jisoo, v_minho, v_yuna);
  delete from teacher_availability where teacher_id in (v_emma, v_liam);
  delete from notifications where user_id in (v_master, v_emma, v_liam, v_jisoo, v_minho, v_yuna);
  update wallets set balance_minutes = 0, reserved_minutes = 0
   where student_id in (v_jisoo, v_minho, v_yuna);

  -- -------------------------------------------------------------------------
  -- Teacher profiles
  -- -------------------------------------------------------------------------
  update profiles set country = '영국', bio = '런던 거주' where id = v_emma;
  update profiles set country = '미국', bio = '시카고 거주' where id = v_liam;
  update profiles set country = '대한민국' where id in (v_jisoo, v_minho, v_yuna);

  update teacher_profiles set
    headline = '비즈니스 영어 · IELTS 8.5 · 10년 경력',
    intro = E'안녕하세요, Emma입니다.\n\n외국계 기업에서 8년간 일한 경험을 바탕으로 실제 회의와 이메일에서 바로 쓰는 표현을 가르칩니다. 발표·협상·면접 준비를 특히 많이 도와드렸어요.\n\n첫 수업에서는 목표를 함께 정하고, 매 수업마다 교정 노트를 남겨드립니다.',
    specialties = array['비즈니스', 'IELTS', '면접 준비', '회화'],
    speaks_languages = array['English', '한국어(초급)'],
    native_language = 'English',
    years_experience = 10,
    payout_krw_per_hour = 20000,
    is_published = true
  where id = v_emma;

  update teacher_profiles set
    headline = '미국식 발음 교정 · 프리토킹',
    intro = E'Hi, I''m Liam!\n\n발음과 억양을 집중적으로 교정합니다. 어색한 부분을 그때그때 짚어드리고, 수업이 끝나면 연습할 문장을 정리해드려요.\n\n영어로 말하는 것이 아직 부담스러운 분도 편하게 오세요.',
    specialties = array['발음 교정', '회화', '여행'],
    speaks_languages = array['English', 'Spanish'],
    native_language = 'English',
    years_experience = 4,
    payout_krw_per_hour = 18000,
    is_published = true
  where id = v_liam;

  -- Weekly availability, stored in UTC. 00:00-04:00Z is 09:00-13:00 in Seoul.
  insert into teacher_availability (teacher_id, weekday, start_minute, end_minute)
  values
    (v_emma, 1, 0, 240), (v_emma, 2, 0, 240), (v_emma, 3, 0, 240),
    (v_emma, 4, 0, 240), (v_emma, 5, 0, 240),
    (v_emma, 1, 600, 780), (v_emma, 3, 600, 780),
    (v_liam, 1, 0, 300), (v_liam, 3, 0, 300), (v_liam, 5, 0, 300),
    (v_liam, 6, 60, 300);

  -- -------------------------------------------------------------------------
  -- Credit
  -- -------------------------------------------------------------------------
  insert into payment_orders (student_id, hours, minutes, amount_krw, method, status,
                              provider, idempotency_key, paid_at)
  values (v_jisoo, 20, 1200, 600000, 'card', 'paid', 'mock', 'seed-jisoo', now() - interval '40 days')
  returning id into v_order;
  perform apply_credit(v_jisoo, 'topup', 1200, 0, null, null, v_order, '20시간 충전 (card)');

  insert into payment_orders (student_id, hours, minutes, amount_krw, method, status,
                              provider, idempotency_key, paid_at)
  values (v_minho, 10, 600, 300000, 'naverpay', 'paid', 'mock', 'seed-minho', now() - interval '20 days')
  returning id into v_order;
  perform apply_credit(v_minho, 'topup', 600, 0, null, null, v_order, '10시간 충전 (naverpay)');

  insert into payment_orders (student_id, hours, minutes, amount_krw, method, status,
                              provider, idempotency_key, paid_at)
  values (v_yuna, 4, 240, 120000, 'kakaopay', 'paid', 'mock', 'seed-yuna', now() - interval '5 days')
  returning id into v_order;
  perform apply_credit(v_yuna, 'topup', 240, 0, null, null, v_order, '4시간 충전 (kakaopay)');

  insert into student_teachers (student_id, teacher_id) values
    (v_jisoo, v_emma), (v_jisoo, v_liam), (v_minho, v_emma), (v_yuna, v_liam)
  on conflict do nothing;

  -- -------------------------------------------------------------------------
  -- A month of finished lessons for 김지수 with Emma
  -- -------------------------------------------------------------------------
  insert into booking_requests (student_id, teacher_id, duration_minutes, weeks, start_date,
                                slots, total_minutes, status, student_note, teacher_note,
                                proposed_by, expires_at, responded_at, credit_held)
  values (v_jisoo, v_emma, 60, 4, (current_date - 35)::date,
          '[{"weekday":1,"startMinute":60},{"weekday":3,"startMinute":60}]'::jsonb,
          480, 'accepted', '회의에서 쓰는 표현 위주로 부탁드려요.', '좋습니다! 자료 준비할게요.',
          v_jisoo, now() - interval '36 days', now() - interval '36 days', false)
  returning id into v_request;
  perform apply_credit(v_jisoo, 'lesson_charge', -480, 0, v_request, null, null, '수업 확정 차감');

  for v_week in 0..3 loop
    insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes,
                         status, started_at, ended_at, actual_minutes, topic)
    values (v_request, v_jisoo, v_emma,
            (current_date - 35 + v_week * 7)::timestamp at time zone 'UTC' + interval '1 hour',
            60, 'completed',
            (current_date - 35 + v_week * 7)::timestamp at time zone 'UTC' + interval '1 hour',
            (current_date - 35 + v_week * 7)::timestamp at time zone 'UTC' + interval '2 hours',
            least(58 + v_week, 60), ('주간 회의 표현 ' || (v_week + 1)))
    returning id into v_lesson;

    insert into lesson_messages (lesson_id, kind, body) values (v_lesson, 'system', '수업이 시작되었습니다.');
    insert into lesson_messages (lesson_id, sender_id, kind, body)
    values (v_lesson, v_jisoo, 'text', '안녕하세요 선생님! 오늘도 잘 부탁드립니다.'),
           (v_lesson, v_emma, 'text', 'Hi Jisoo! Let''s start with last week''s homework.');
    insert into lesson_messages (lesson_id, kind, body) values (v_lesson, 'system', '수업이 종료되었습니다.');

    insert into lesson_feedback (lesson_id, teacher_id, kind, body, offset_seconds,
                                 quoted_text, corrected_text)
    values (v_lesson, v_emma, 'live',
            '관사가 빠졌어요. 경력을 말할 때는 "years of experience"가 자연스럽습니다.',
            320, 'I have 3 years experience', 'I have 3 years of experience'),
           (v_lesson, v_emma, 'live',
            '"discuss"는 전치사 없이 바로 목적어를 씁니다.',
            980, 'Let''s discuss about the budget', 'Let''s discuss the budget');

    insert into lesson_feedback (lesson_id, teacher_id, kind, body, pronunciation, fluency,
                                 grammar, vocabulary, homework, new_vocabulary)
    values (v_lesson, v_emma,
            'summary',
            '전반적으로 좋았습니다. 문장을 시작할 때 망설임이 줄었어요. 다음 시간에는 관사에 집중해 봅시다.',
            4, 3 + (v_week / 2), 3 + (v_week / 2), 4,
            '오늘 배운 표현으로 회의 스크립트 한 단락 써오기',
            array['procurement', 'stakeholder', 'deliverable']);

    if v_week < 2 then
      insert into lesson_reviews (lesson_id, student_id, teacher_id, rating, comment)
      values (
        v_lesson, v_jisoo, v_emma, 5,
        case v_week
          when 0 then '교정을 바로바로 짚어주셔서 정말 도움이 됩니다.'
          else '수업 후 정리해주신 노트를 계속 다시 보게 돼요.'
        end
      );
    end if;
  end loop;

  -- 박민호: one completed lesson and one no-show with Liam
  insert into booking_requests (student_id, teacher_id, duration_minutes, weeks, start_date,
                                slots, total_minutes, status, proposed_by, expires_at,
                                responded_at, credit_held)
  values (v_minho, v_liam, 30, 2, (current_date - 14)::date,
          '[{"weekday":5,"startMinute":120}]'::jsonb, 60, 'accepted',
          v_minho, now() - interval '15 days', now() - interval '15 days', false)
  returning id into v_request;
  perform apply_credit(v_minho, 'lesson_charge', -60, 0, v_request, null, null, '수업 확정 차감');

  insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes,
                       status, started_at, ended_at, actual_minutes)
  values (v_request, v_minho, v_liam,
          (current_date - 14)::timestamp at time zone 'UTC' + interval '2 hours', 30,
          'completed',
          (current_date - 14)::timestamp at time zone 'UTC' + interval '2 hours',
          (current_date - 14)::timestamp at time zone 'UTC' + interval '2 hours 29 minutes', 29);

  insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes,
                       status, ended_at)
  values (v_request, v_minho, v_liam,
          (current_date - 7)::timestamp at time zone 'UTC' + interval '2 hours', 30,
          'no_show', (current_date - 7)::timestamp at time zone 'UTC' + interval '2 hours 20 minutes');

  -- -------------------------------------------------------------------------
  -- Upcoming: one lesson starting shortly, and a full future schedule
  -- -------------------------------------------------------------------------
  insert into booking_requests (student_id, teacher_id, duration_minutes, weeks, start_date,
                                slots, total_minutes, status, proposed_by, expires_at,
                                responded_at, credit_held)
  values (v_jisoo, v_emma, 60, 4, current_date,
          '[{"weekday":2,"startMinute":60}]'::jsonb, 240, 'accepted',
          v_jisoo, now() + interval '2 days', now() - interval '1 day', false)
  returning id into v_request;
  perform apply_credit(v_jisoo, 'lesson_charge', -240, 0, v_request, null, null, '수업 확정 차감');

  -- Starts in 20 minutes, so the "수업 시작" button is nearly live on load.
  insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes, topic)
  values (v_request, v_jisoo, v_emma, now() + interval '20 minutes', 60, '분기 실적 발표 리허설');

  for v_week in 1..3 loop
    insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes)
    values (v_request, v_jisoo, v_emma, now() + (v_week * interval '7 days'), 60);
  end loop;

  -- -------------------------------------------------------------------------
  -- Open requests: one waiting on the teacher, one counter-offer waiting on
  -- the student, so both inboxes have something in them.
  -- -------------------------------------------------------------------------
  insert into booking_requests (student_id, teacher_id, duration_minutes, weeks, start_date,
                                slots, total_minutes, status, student_note, proposed_by,
                                expires_at, credit_held)
  values (v_minho, v_emma, 60, 4, (current_date + 7)::date,
          '[{"weekday":4,"startMinute":120}]'::jsonb, 240, 'pending',
          '이직 면접 준비를 하고 싶습니다.', v_minho, now() + interval '2 days', true)
  returning id into v_request;
  perform apply_credit(v_minho, 'booking_hold', 0, 240, v_request, null, null, '수업 신청 예약');

  insert into booking_requests (student_id, teacher_id, duration_minutes, weeks, start_date,
                                slots, total_minutes, status, teacher_note, proposed_by,
                                expires_at, credit_held)
  values (v_yuna, v_liam, 30, 4, (current_date + 5)::date,
          '[{"weekday":6,"startMinute":120}]'::jsonb, 120, 'countered',
          '금요일은 어려워서 토요일 오전은 어떠세요?', v_liam, now() + interval '2 days', false);

  -- -------------------------------------------------------------------------
  -- One settled month, so the master and teacher dashboards have numbers
  -- -------------------------------------------------------------------------
  insert into notifications (user_id, kind, title, body, link) values
    (v_emma, 'booking_request', '새로운 수업 신청이 도착했습니다',
     '박민호 · 주 1회 · 회당 60분 · 4주', '/teacher/requests'),
    (v_yuna, 'booking_countered', 'Liam Ford 선생님이 다른 시간을 제안했습니다',
     '금요일은 어려워서 토요일 오전은 어떠세요?', '/lessons?tab=requests'),
    (v_jisoo, 'lesson_completed', '수업이 종료되었습니다',
     '선생님의 피드백을 확인해 보세요.', '/lessons?tab=past');

  -- The taught counter is normally maintained by end_lesson(); these rows were
  -- inserted straight into the table, so bring it in line by hand.
  update teacher_profiles t
     set lessons_taught = (
       select count(*) from lessons l where l.teacher_id = t.id and l.status = 'completed'
     )
   where t.id in (v_emma, v_liam);

  raise notice 'seed complete: master@tutory.app / emma@tutory.app / liam@tutory.app / jisoo@tutory.app / minho@tutory.app / yuna@tutory.app';
end $$;

drop function seed_user(text, text, user_role, text);
