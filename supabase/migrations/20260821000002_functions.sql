-- Tutory — transactional business logic.
-- Every operation that moves credit or creates lessons lives here so it runs in
-- a single transaction under row locks. The TypeScript domain layer mirrors these
-- rules for client-side previews; Postgres is the authority.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app_role(p_user uuid default auth.uid())
returns user_role language sql stable security definer set search_path = public as $$
  select role from profiles where id = p_user;
$$;

create or replace function is_master(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'master' from profiles where id = p_user), false);
$$;

create or replace function is_teacher(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'teacher' from profiles where id = p_user), false);
$$;

-- True when the caller is the student, the teacher, or the master for a lesson.
create or replace function can_access_lesson(p_lesson uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from lessons l
    where l.id = p_lesson
      and (l.student_id = p_user or l.teacher_id = p_user or is_master(p_user))
  );
$$;

create or replace function touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- True only when the statement is coming straight from a browser client.
-- The SECURITY DEFINER functions below run as the function owner, and the cron
-- jobs run as postgres, so both fall outside this set and pass the guard
-- triggers in 0003 that keep clients from writing state by hand.
-- Deriving this from the effective role rather than a session flag means it
-- cannot leak across statements or be set by the client.
create or replace function is_client_write()
returns boolean language sql stable as $$
  select current_user in ('authenticated', 'anon');
$$;

create trigger profiles_touch before update on profiles
  for each row execute function touch_updated_at();
create trigger teacher_profiles_touch before update on teacher_profiles
  for each row execute function touch_updated_at();
create trigger lessons_touch before update on lessons
  for each row execute function touch_updated_at();
create trigger lesson_feedback_touch before update on lesson_feedback
  for each row execute function touch_updated_at();

-- Every new auth user gets a profile; students also get a wallet, teachers a
-- catalogue row. The role is read from the sign-up metadata.
create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role user_role;
begin
  v_role := coalesce(
    nullif(new.raw_user_meta_data->>'role', '')::user_role,
    'student'
  );
  -- Only an existing master may mint another master; self-service sign-up cannot.
  if v_role = 'master' and exists (select 1 from profiles where role = 'master') then
    v_role := 'student';
  end if;

  insert into profiles (id, role, full_name, avatar_url, timezone)
  values (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url',
    coalesce(nullif(new.raw_user_meta_data->>'timezone', ''), 'Asia/Seoul')
  )
  on conflict (id) do nothing;

  if v_role = 'teacher' then
    insert into teacher_profiles (id) values (new.id) on conflict (id) do nothing;
  elsif v_role = 'student' then
    -- Only students hold lesson credit; the master settles, it does not buy.
    insert into wallets (student_id) values (new.id) on conflict (student_id) do nothing;
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create or replace function notify_user(p_user uuid, p_kind text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, title, body, link)
  values (p_user, p_kind, p_title, p_body, p_link);
$$;

-- ---------------------------------------------------------------------------
-- Credit primitives
-- ---------------------------------------------------------------------------
-- Applies a signed change to a wallet under a row lock and writes the ledger.
-- The wallet's own CHECK constraints reject any move that would take balance or
-- hold negative, or push the hold past the balance.
create or replace function apply_credit(
  p_student uuid,
  p_reason ledger_reason,
  p_delta_minutes int,
  p_delta_reserved int,
  p_booking_request uuid default null,
  p_lesson uuid default null,
  p_payment_order uuid default null,
  p_memo text default null
) returns wallets language plpgsql security definer set search_path = public as $$
declare
  v_wallet wallets;
begin
  select * into v_wallet from wallets where student_id = p_student for update;
  if not found then
    insert into wallets (student_id) values (p_student)
    on conflict (student_id) do nothing;
    select * into v_wallet from wallets where student_id = p_student for update;
  end if;

  if p_delta_reserved > 0
     and (v_wallet.balance_minutes - v_wallet.reserved_minutes) < p_delta_reserved then
    raise exception 'INSUFFICIENT_CREDIT: 잔여 수업시간이 부족합니다 (필요 %분, 사용가능 %분)',
      p_delta_reserved, v_wallet.balance_minutes - v_wallet.reserved_minutes
      using errcode = 'P0001';
  end if;

  update wallets
     set balance_minutes = balance_minutes + p_delta_minutes,
         reserved_minutes = reserved_minutes + p_delta_reserved,
         updated_at = now()
   where student_id = p_student
   returning * into v_wallet;

  insert into credit_ledger (
    student_id, reason, delta_minutes, delta_reserved_minutes,
    balance_after, reserved_after, booking_request_id, lesson_id, payment_order_id, memo
  ) values (
    p_student, p_reason, p_delta_minutes, p_delta_reserved,
    v_wallet.balance_minutes, v_wallet.reserved_minutes,
    p_booking_request, p_lesson, p_payment_order, p_memo
  );

  return v_wallet;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payments (structure only — no PG is wired up yet)
-- ---------------------------------------------------------------------------
create or replace function create_topup_order(
  p_hours int,
  p_method payment_method,
  p_idempotency_key text,
  p_provider text default 'mock'
) returns payment_orders language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := auth.uid();
  v_order payment_orders;
begin
  if v_student is null then
    raise exception 'NOT_AUTHORIZED: 로그인이 필요합니다' using errcode = 'P0001';
  end if;
  if p_hours is null or p_hours < 1 or p_hours > 100 then
    raise exception 'INVALID_TOPUP: 충전은 1시간 단위, 최소 1시간 최대 100시간입니다' using errcode = 'P0001';
  end if;

  -- Re-submitting the same key returns the original order instead of a duplicate.
  select * into v_order from payment_orders
   where student_id = v_student and idempotency_key = p_idempotency_key;
  if found then
    return v_order;
  end if;

  insert into payment_orders (
    student_id, hours, minutes, amount_krw, method, provider, idempotency_key
  ) values (
    v_student, p_hours, p_hours * 60, p_hours * 30000, p_method, p_provider, p_idempotency_key
  ) returning * into v_order;

  return v_order;
end;
$$;

-- Called from the server after the provider confirms. Credits the wallet exactly
-- once: a second call on an already-paid order is a no-op.
create or replace function confirm_topup_order(
  p_order_id uuid,
  p_provider_payment_key text default null,
  p_receipt_url text default null,
  p_raw jsonb default null
) returns payment_orders language plpgsql security definer set search_path = public as $$
declare
  v_order payment_orders;
begin
  select * into v_order from payment_orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: 결제 주문을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_order.status = 'paid' then
    return v_order;
  end if;
  if v_order.status <> 'pending' then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 주문입니다', v_order.status using errcode = 'P0001';
  end if;

  update payment_orders
     set status = 'paid',
         provider_payment_key = coalesce(p_provider_payment_key, provider_payment_key),
         receipt_url = coalesce(p_receipt_url, receipt_url),
         raw_payload = coalesce(p_raw, raw_payload),
         paid_at = now()
   where id = p_order_id
   returning * into v_order;

  perform apply_credit(
    v_order.student_id, 'topup', v_order.minutes, 0,
    null, null, v_order.id,
    format('%s시간 충전 (%s)', v_order.hours, v_order.method)
  );

  perform notify_user(
    v_order.student_id, 'payment',
    format('%s시간이 충전되었습니다', v_order.hours),
    format('%s원 결제가 완료되었습니다.', to_char(v_order.amount_krw, 'FM999,999,999')),
    '/wallet'
  );

  return v_order;
end;
$$;

create or replace function fail_topup_order(p_order_id uuid, p_reason text)
returns payment_orders language plpgsql security definer set search_path = public as $$
declare
  v_order payment_orders;
begin
  update payment_orders
     set status = 'failed', failure_reason = p_reason, canceled_at = now()
   where id = p_order_id and status = 'pending'
   returning * into v_order;
  if not found then
    select * into v_order from payment_orders where id = p_order_id;
  end if;
  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Schedule expansion (mirrors expandWeeklyPlan in src/lib/domain/schedule.ts)
-- ---------------------------------------------------------------------------
create or replace function expand_weekly_plan(
  p_start_date date,
  p_slots jsonb,
  p_weeks int
) returns table (starts_at timestamptz)
language sql immutable as $$
  select (
    p_start_date::timestamp
    + make_interval(
        days => ((slot->>'weekday')::int - extract(dow from p_start_date)::int + 7) % 7 + w * 7
      )
    + make_interval(mins => (slot->>'startMinute')::int)
  ) at time zone 'UTC'
  from jsonb_array_elements(p_slots) as slot,
       generate_series(0, p_weeks - 1) as w
  order by 1;
$$;

create or replace function validate_plan_slots(p_slots jsonb, p_duration int)
returns void language plpgsql immutable as $$
declare
  slot jsonb;
  v_weekday int;
  v_start int;
  v_seen text[] := '{}';
  v_key text;
begin
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) = 0 then
    raise exception 'INVALID_SLOT: 수업 시간을 최소 1개 선택해 주세요' using errcode = 'P0001';
  end if;
  if p_duration < 30 or p_duration > 240 or p_duration % 30 <> 0 then
    raise exception 'INVALID_DURATION: 수업 시간은 30분 단위(30~240분)여야 합니다' using errcode = 'P0001';
  end if;

  for slot in select * from jsonb_array_elements(p_slots) loop
    v_weekday := (slot->>'weekday')::int;
    v_start := (slot->>'startMinute')::int;
    if v_weekday is null or v_weekday < 0 or v_weekday > 6 then
      raise exception 'INVALID_SLOT: 요일이 올바르지 않습니다' using errcode = 'P0001';
    end if;
    if v_start is null or v_start < 0 or v_start >= 1440 or v_start % 30 <> 0 then
      raise exception 'INVALID_SLOT: 시작 시각은 30분 단위여야 합니다' using errcode = 'P0001';
    end if;
    if v_start + p_duration > 1440 then
      raise exception 'INVALID_SLOT: 수업이 자정을 넘을 수 없습니다' using errcode = 'P0001';
    end if;
    v_key := v_weekday || ':' || v_start;
    if v_key = any(v_seen) then
      raise exception 'DUPLICATE_SLOT: 같은 요일·시간을 중복 신청할 수 없습니다' using errcode = 'P0001';
    end if;
    v_seen := array_append(v_seen, v_key);
  end loop;

  -- Same-day slots must not overlap each other.
  if exists (
    select 1
    from jsonb_array_elements(p_slots) a, jsonb_array_elements(p_slots) b
    where a <> b
      and (a->>'weekday')::int = (b->>'weekday')::int
      and (a->>'startMinute')::int < (b->>'startMinute')::int
      and (b->>'startMinute')::int < (a->>'startMinute')::int + p_duration
  ) then
    raise exception 'DUPLICATE_SLOT: 같은 요일의 수업 시간이 서로 겹칩니다' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------
create or replace function submit_booking_request(
  p_teacher_id uuid,
  p_duration_minutes int,
  p_weeks int,
  p_start_date date,
  p_slots jsonb,
  p_note text default null
) returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := auth.uid();
  v_total int;
  v_first timestamptz;
  v_expires timestamptz;
  v_request booking_requests;
  v_has_windows boolean;
  v_bad timestamptz;
begin
  if v_student is null then
    raise exception 'NOT_AUTHORIZED: 로그인이 필요합니다' using errcode = 'P0001';
  end if;
  if app_role(v_student) <> 'student' then
    raise exception 'NOT_AUTHORIZED: 학생 계정만 수업을 신청할 수 있습니다' using errcode = 'P0001';
  end if;
  if not exists (select 1 from teacher_profiles where id = p_teacher_id and is_published) then
    raise exception 'NOT_FOUND: 수업 중인 선생님이 아닙니다' using errcode = 'P0001';
  end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 12 then
    raise exception 'INVALID_WEEKS: 수업 기간은 1~12주여야 합니다' using errcode = 'P0001';
  end if;

  perform validate_plan_slots(p_slots, p_duration_minutes);
  v_total := jsonb_array_length(p_slots) * p_duration_minutes * p_weeks;

  select min(starts_at) into v_first
    from expand_weekly_plan(p_start_date, p_slots, p_weeks);
  if v_first is null then
    raise exception 'INVALID_SLOT: 생성된 수업이 없습니다' using errcode = 'P0001';
  end if;
  if v_first <= now() then
    raise exception 'INVALID_SLOT: 이미 지난 시간으로는 신청할 수 없습니다' using errcode = 'P0001';
  end if;

  -- Teacher's declared hours. No windows at all means "not restricted".
  select exists (select 1 from teacher_availability where teacher_id = p_teacher_id)
    into v_has_windows;
  if v_has_windows then
    select o.starts_at into v_bad
      from expand_weekly_plan(p_start_date, p_slots, p_weeks) o
     where not exists (
       select 1 from teacher_availability a
        where a.teacher_id = p_teacher_id
          and a.weekday = extract(dow from o.starts_at at time zone 'UTC')::int
          and a.start_minute <= (extract(hour from o.starts_at at time zone 'UTC') * 60
                                 + extract(minute from o.starts_at at time zone 'UTC'))::int
          and a.end_minute >= (extract(hour from o.starts_at at time zone 'UTC') * 60
                               + extract(minute from o.starts_at at time zone 'UTC'))::int + p_duration_minutes
     )
     limit 1;
    if v_bad is not null then
      raise exception 'OUTSIDE_AVAILABILITY: 선생님이 수업 가능한 시간이 아닙니다 (%)', v_bad
        using errcode = 'P0001';
    end if;
  end if;

  -- Neither calendar may already be busy at any occurrence.
  select o.starts_at into v_bad
    from expand_weekly_plan(p_start_date, p_slots, p_weeks) o
    join lessons l
      on l.status in ('scheduled', 'live')
     and (l.student_id = v_student or l.teacher_id = p_teacher_id)
     and tstzrange(l.starts_at, l.ends_at)
         && tstzrange(o.starts_at, o.starts_at + make_interval(mins => p_duration_minutes))
   limit 1;
  if v_bad is not null then
    raise exception 'SLOT_CONFLICT: 이미 예약된 수업과 시간이 겹칩니다 (%)', v_bad using errcode = 'P0001';
  end if;

  -- ...and neither may already be promised to a request still awaiting an answer.
  select o.starts_at into v_bad
    from expand_weekly_plan(p_start_date, p_slots, p_weeks) o
    join booking_requests r
      on r.status in ('pending', 'countered')
     and (r.student_id = v_student or r.teacher_id = p_teacher_id)
    join expand_weekly_plan(r.start_date, r.slots, r.weeks) ro on true
   where tstzrange(ro.starts_at, ro.starts_at + make_interval(mins => r.duration_minutes))
         && tstzrange(o.starts_at, o.starts_at + make_interval(mins => p_duration_minutes))
   limit 1;
  if v_bad is not null then
    raise exception 'SLOT_CONFLICT: 응답 대기 중인 다른 신청과 시간이 겹칩니다 (%)', v_bad
      using errcode = 'P0001';
  end if;

  -- Hold the credit. Raises INSUFFICIENT_CREDIT if the wallet cannot cover it.
  v_expires := least(now() + interval '48 hours', v_first);

  insert into booking_requests (
    student_id, teacher_id, duration_minutes, weeks, start_date, slots,
    total_minutes, student_note, proposed_by, expires_at
  ) values (
    v_student, p_teacher_id, p_duration_minutes, p_weeks, p_start_date, p_slots,
    v_total, p_note, v_student, v_expires
  ) returning * into v_request;

  perform apply_credit(v_student, 'booking_hold', 0, v_total, v_request.id, null, null, '수업 신청 예약');

  -- Following a teacher you book with is implicit.
  insert into student_teachers (student_id, teacher_id)
  values (v_student, p_teacher_id) on conflict do nothing;

  perform notify_user(
    p_teacher_id, 'booking_request', '새로운 수업 신청이 도착했습니다',
    format('%s · 주 %s회 · 회당 %s분 · %s주',
           (select full_name from profiles where id = v_student),
           jsonb_array_length(p_slots), p_duration_minutes, p_weeks),
    '/teacher/requests'
  );

  return v_request;
end;
$$;

-- Teacher accepts (creates the lessons and spends the hold) or declines
-- (returns the hold). The whole thing is one transaction, so a slot that was
-- taken in the meantime rolls the acceptance back rather than half-booking.
create or replace function respond_to_booking_request(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
) returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_request booking_requests;
  v_student_name text;
  v_teacher_name text;
begin
  select * into v_request from booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업 신청을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_request.teacher_id <> v_actor and not is_master(v_actor) then
    raise exception 'NOT_AUTHORIZED: 해당 신청에 응답할 권한이 없습니다' using errcode = 'P0001';
  end if;
  if v_request.status not in ('pending', 'countered') then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 신청입니다', v_request.status using errcode = 'P0001';
  end if;
  if now() >= v_request.expires_at then
    raise exception 'EXPIRED: 응답 기한이 지난 신청입니다' using errcode = 'P0001';
  end if;

  select full_name into v_student_name from profiles where id = v_request.student_id;
  select full_name into v_teacher_name from profiles where id = v_request.teacher_id;

  if p_accept then
    -- Spend the hold, then materialise the lessons. The exclusion constraints on
    -- `lessons` are the final word on double-booking.
    perform apply_credit(
      v_request.student_id, 'lesson_charge',
      -v_request.total_minutes, -v_request.total_minutes,
      v_request.id, null, null, '수업 확정 차감'
    );

    begin
      insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes)
      select v_request.id, v_request.student_id, v_request.teacher_id, o.starts_at, v_request.duration_minutes
        from expand_weekly_plan(v_request.start_date, v_request.slots, v_request.weeks) o;
    exception when exclusion_violation then
      -- Someone booked one of these slots between submission and acceptance.
      raise exception 'SLOT_CONFLICT: 신청 이후 해당 시간에 다른 수업이 확정되었습니다' using errcode = 'P0001';
    end;

    update booking_requests
       set status = 'accepted', teacher_note = p_note, responded_at = now()
     where id = p_request_id
     returning * into v_request;

    perform notify_user(
      v_request.student_id, 'booking_accepted',
      format('%s 선생님이 수업을 수락했습니다', v_teacher_name),
      format('%s분 수업 %s회가 확정되었습니다.',
             v_request.duration_minutes,
             jsonb_array_length(v_request.slots) * v_request.weeks),
      '/lessons'
    );
  else
    perform apply_credit(
      v_request.student_id, 'hold_release', 0, -v_request.total_minutes,
      v_request.id, null, null, '수업 신청 거절'
    );

    update booking_requests
       set status = 'declined', teacher_note = p_note, responded_at = now()
     where id = p_request_id
     returning * into v_request;

    perform notify_user(
      v_request.student_id, 'booking_declined',
      format('%s 선생님이 수업을 거절했습니다', v_teacher_name),
      coalesce(p_note, '다른 시간을 제안해 보세요.'),
      format('/teachers/%s', v_request.teacher_id)
    );
  end if;

  return v_request;
end;
$$;

create or replace function withdraw_booking_request(p_request_id uuid)
returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_request booking_requests;
begin
  select * into v_request from booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업 신청을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_request.student_id <> v_actor then
    raise exception 'NOT_AUTHORIZED: 본인의 신청만 취소할 수 있습니다' using errcode = 'P0001';
  end if;
  if v_request.status not in ('pending', 'countered') then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 신청입니다', v_request.status using errcode = 'P0001';
  end if;

  perform apply_credit(
    v_request.student_id, 'hold_release', 0, -v_request.total_minutes,
    v_request.id, null, null, '수업 신청 철회'
  );

  update booking_requests set status = 'withdrawn', responded_at = now()
   where id = p_request_id returning * into v_request;
  return v_request;
end;
$$;

-- Swept by a scheduled job (pg_cron) — see 0004_cron.sql.
create or replace function expire_booking_requests()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_request booking_requests;
  v_count int := 0;
begin
  for v_request in
    select * from booking_requests
     where status in ('pending', 'countered') and expires_at <= now()
     order by expires_at
     for update skip locked
  loop
    perform apply_credit(
      v_request.student_id, 'hold_release', 0, -v_request.total_minutes,
      v_request.id, null, null, '응답 기한 만료'
    );
    update booking_requests set status = 'expired', responded_at = now() where id = v_request.id;
    perform notify_user(
      v_request.student_id, 'booking_expired', '수업 신청이 만료되었습니다',
      '선생님이 기한 내에 응답하지 않아 예약된 시간이 반환되었습니다.', '/lessons'
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lesson lifecycle
-- ---------------------------------------------------------------------------
-- The room opens 10 minutes before the start and closes 15 minutes after the end.
create or replace function lesson_room_open(p_lesson lessons, p_now timestamptz default now())
returns boolean language sql immutable as $$
  select p_lesson.status in ('scheduled', 'live')
     and p_now >= p_lesson.starts_at - interval '10 minutes'
     and p_now <= p_lesson.starts_at + make_interval(mins => p_lesson.duration_minutes) + interval '15 minutes';
$$;

create or replace function start_lesson(p_lesson_id uuid)
returns lessons language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_lesson lessons;
begin
  select * into v_lesson from lessons where id = p_lesson_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_lesson.student_id <> v_actor and v_lesson.teacher_id <> v_actor then
    raise exception 'NOT_AUTHORIZED: 이 수업의 참가자가 아닙니다' using errcode = 'P0001';
  end if;
  if v_lesson.status = 'live' then
    return v_lesson;  -- the other side already opened the room
  end if;
  if v_lesson.status <> 'scheduled' then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 수업입니다', v_lesson.status using errcode = 'P0001';
  end if;
  if not lesson_room_open(v_lesson) then
    if now() < v_lesson.starts_at then
      raise exception 'ROOM_NOT_OPEN: 수업 시작 10분 전부터 입장할 수 있습니다' using errcode = 'P0001';
    else
      raise exception 'ROOM_CLOSED: 수업 입장 가능 시간이 지났습니다' using errcode = 'P0001';
    end if;
  end if;

  update lessons set status = 'live', started_at = coalesce(started_at, now())
   where id = p_lesson_id returning * into v_lesson;

  insert into lesson_messages (lesson_id, kind, body)
  values (p_lesson_id, 'system', '수업이 시작되었습니다.');

  perform notify_user(
    case when v_actor = v_lesson.teacher_id then v_lesson.student_id else v_lesson.teacher_id end,
    'lesson_started', '수업이 시작되었습니다', '수업방에 입장해 주세요.',
    format('/room/%s', p_lesson_id)
  );

  return v_lesson;
end;
$$;

create or replace function end_lesson(p_lesson_id uuid)
returns lessons language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_lesson lessons;
  v_minutes int;
begin
  select * into v_lesson from lessons where id = p_lesson_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_lesson.student_id <> v_actor and v_lesson.teacher_id <> v_actor and not is_master(v_actor) then
    raise exception 'NOT_AUTHORIZED: 이 수업의 참가자가 아닙니다' using errcode = 'P0001';
  end if;
  if v_lesson.status = 'completed' then
    return v_lesson;
  end if;
  if v_lesson.status <> 'live' then
    raise exception 'ILLEGAL_TRANSITION: 진행 중인 수업이 아닙니다' using errcode = 'P0001';
  end if;

  -- Pay for the time actually spent in the room, never more than was booked.
  v_minutes := least(
    greatest(ceil(extract(epoch from (now() - v_lesson.started_at)) / 60)::int, 1),
    v_lesson.duration_minutes
  );

  update lessons
     set status = 'completed', ended_at = now(), actual_minutes = v_minutes
   where id = p_lesson_id returning * into v_lesson;

  update teacher_profiles set lessons_taught = lessons_taught + 1 where id = v_lesson.teacher_id;

  insert into lesson_messages (lesson_id, kind, body)
  values (p_lesson_id, 'system', '수업이 종료되었습니다.');

  perform notify_user(
    v_lesson.student_id, 'lesson_completed', '수업이 종료되었습니다',
    '선생님의 피드백을 확인해 보세요.', format('/lessons/%s', p_lesson_id)
  );

  return v_lesson;
end;
$$;

-- Student cancels: full refund outside 12h, half (rounded up to a 30-minute
-- block) inside. Teacher cancels: always a full refund.
create or replace function cancel_lesson(p_lesson_id uuid, p_reason text default null)
returns lessons language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_lesson lessons;
  v_refund int;
  v_status lesson_status;
  v_by text;
begin
  select * into v_lesson from lessons where id = p_lesson_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_lesson.status <> 'scheduled' then
    raise exception 'ILLEGAL_TRANSITION: 예정된 수업만 취소할 수 있습니다' using errcode = 'P0001';
  end if;

  if v_lesson.teacher_id = v_actor or (is_master(v_actor) and v_lesson.student_id <> v_actor) then
    v_status := 'canceled_by_teacher';
    v_refund := v_lesson.duration_minutes;
    v_by := '선생님';
  elsif v_lesson.student_id = v_actor then
    v_status := 'canceled_by_student';
    if v_lesson.starts_at - now() >= interval '12 hours' then
      v_refund := v_lesson.duration_minutes;
    else
      v_refund := least(
        ceil((v_lesson.duration_minutes * 0.5) / 30.0)::int * 30,
        v_lesson.duration_minutes
      );
    end if;
    v_by := '학생';
  else
    raise exception 'NOT_AUTHORIZED: 이 수업을 취소할 권한이 없습니다' using errcode = 'P0001';
  end if;

  update lessons
     set status = v_status, cancel_reason = p_reason, refunded_minutes = v_refund
   where id = p_lesson_id returning * into v_lesson;

  if v_refund > 0 then
    perform apply_credit(
      v_lesson.student_id, 'cancel_refund', v_refund, 0,
      null, p_lesson_id, null, format('%s 취소 환불', v_by)
    );
  end if;

  perform notify_user(
    case when v_actor = v_lesson.teacher_id then v_lesson.student_id else v_lesson.teacher_id end,
    'lesson_canceled', '수업이 취소되었습니다',
    coalesce(p_reason, format('%s이(가) 수업을 취소했습니다.', v_by)),
    '/lessons'
  );

  return v_lesson;
end;
$$;

-- Teacher marks a student no-show once the room has closed. The teacher is still
-- paid for the slot, so no credit comes back.
create or replace function mark_no_show(p_lesson_id uuid)
returns lessons language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_lesson lessons;
begin
  select * into v_lesson from lessons where id = p_lesson_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_lesson.teacher_id <> v_actor and not is_master(v_actor) then
    raise exception 'NOT_AUTHORIZED: 선생님만 노쇼 처리를 할 수 있습니다' using errcode = 'P0001';
  end if;
  if v_lesson.status not in ('scheduled', 'live') then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 수업입니다', v_lesson.status using errcode = 'P0001';
  end if;
  if now() < v_lesson.starts_at + interval '15 minutes' then
    raise exception 'ROOM_NOT_OPEN: 수업 시작 15분 이후부터 노쇼 처리가 가능합니다' using errcode = 'P0001';
  end if;

  update lessons set status = 'no_show', ended_at = now() where id = p_lesson_id
  returning * into v_lesson;
  return v_lesson;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payouts (master only)
-- ---------------------------------------------------------------------------
create or replace function generate_payouts(p_period_start date, p_period_end date)
returns setof payouts language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_row record;
  v_payout payouts;
  v_rate int;
begin
  if not is_master(v_actor) then
    raise exception 'NOT_AUTHORIZED: 관리자만 정산할 수 있습니다' using errcode = 'P0001';
  end if;
  if p_period_end <= p_period_start then
    raise exception 'INVALID_PERIOD: 정산 기간이 올바르지 않습니다' using errcode = 'P0001';
  end if;

  for v_row in
    select
      l.teacher_id,
      count(*)::int                                        as lesson_count,
      count(distinct l.student_id)::int                    as student_count,
      sum(
        case
          when l.status = 'no_show' then l.duration_minutes
          when l.actual_minutes is null or l.actual_minutes <= 0 then l.duration_minutes
          else least(l.actual_minutes, l.duration_minutes)
        end
      )::int                                               as billable_minutes,
      array_agg(l.id)                                      as lesson_ids
    from lessons l
    where l.status in ('completed', 'no_show')
      and l.starts_at >= p_period_start::timestamp at time zone 'UTC'
      and l.starts_at < p_period_end::timestamp at time zone 'UTC'
      -- A lesson is only ever settled once, even across overlapping periods.
      and not exists (select 1 from payout_lessons pl where pl.lesson_id = l.id)
    group by l.teacher_id
  loop
    select payout_krw_per_hour into v_rate from teacher_profiles where id = v_row.teacher_id;
    v_rate := coalesce(v_rate, 18000);

    insert into payouts (
      teacher_id, period_start, period_end, lesson_count, student_count,
      billable_minutes, payout_krw_per_hour, gross_revenue_krw, amount_krw,
      platform_margin_krw, created_by
    ) values (
      v_row.teacher_id, p_period_start, p_period_end, v_row.lesson_count, v_row.student_count,
      v_row.billable_minutes, v_rate,
      round(v_row.billable_minutes / 60.0 * 30000)::int,
      round(v_row.billable_minutes / 60.0 * v_rate)::int,
      round(v_row.billable_minutes / 60.0 * 30000)::int - round(v_row.billable_minutes / 60.0 * v_rate)::int,
      v_actor
    )
    on conflict (teacher_id, period_start, period_end) do update
      set lesson_count = payouts.lesson_count + excluded.lesson_count,
          billable_minutes = payouts.billable_minutes + excluded.billable_minutes,
          gross_revenue_krw = payouts.gross_revenue_krw + excluded.gross_revenue_krw,
          amount_krw = payouts.amount_krw + excluded.amount_krw,
          platform_margin_krw = payouts.platform_margin_krw + excluded.platform_margin_krw
    returning * into v_payout;

    insert into payout_lessons (payout_id, lesson_id, billable_minutes)
    select v_payout.id, l.id,
           case
             when l.status = 'no_show' then l.duration_minutes
             when l.actual_minutes is null or l.actual_minutes <= 0 then l.duration_minutes
             else least(l.actual_minutes, l.duration_minutes)
           end
      from lessons l
     where l.id = any(v_row.lesson_ids)
    on conflict (lesson_id) do nothing;

    perform notify_user(
      v_row.teacher_id, 'payout', '정산 내역이 생성되었습니다',
      format('%s ~ %s · %s원', p_period_start, p_period_end,
             to_char(v_payout.amount_krw, 'FM999,999,999')),
      '/teacher/earnings'
    );

    return next v_payout;
  end loop;
end;
$$;

create or replace function set_payout_status(p_payout_id uuid, p_status payout_status)
returns payouts language plpgsql security definer set search_path = public as $$
declare
  v_payout payouts;
begin
  if not is_master() then
    raise exception 'NOT_AUTHORIZED: 관리자만 정산 상태를 변경할 수 있습니다' using errcode = 'P0001';
  end if;
  update payouts
     set status = p_status,
         approved_at = case when p_status in ('approved', 'paid') then coalesce(approved_at, now()) else approved_at end,
         paid_at = case when p_status = 'paid' then coalesce(paid_at, now()) else paid_at end
   where id = p_payout_id returning * into v_payout;
  if not found then
    raise exception 'NOT_FOUND: 정산 내역을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  return v_payout;
end;
$$;

-- Keep the cached teacher rating in step with reviews.
create or replace function refresh_teacher_rating()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_teacher uuid := coalesce(new.teacher_id, old.teacher_id);
begin
  update teacher_profiles t
     set rating_avg = coalesce(agg.avg_rating, 0),
         rating_count = coalesce(agg.n, 0)
    from (
      select avg(rating)::numeric(3,2) as avg_rating, count(*)::int as n
        from lesson_reviews where teacher_id = v_teacher
    ) agg
   where t.id = v_teacher;
  return null;
end;
$$;

create trigger lesson_reviews_rating
  after insert or update or delete on lesson_reviews
  for each row execute function refresh_teacher_rating();

-- Signalling rows are worthless once the peers have connected.
create or replace function purge_stale_signals()
returns int language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  delete from webrtc_signals where created_at < now() - interval '2 hours';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
