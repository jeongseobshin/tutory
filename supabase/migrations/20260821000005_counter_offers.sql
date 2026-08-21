-- Counter-offers, and a master-only credit adjustment.
--
-- Until now a teacher could only accept or decline. Declining a workable
-- request over a one-hour difference loses the booking, so a teacher can now
-- propose an alternative schedule that the student accepts or declines.

-- A request either holds the student's credit or it does not. Making that
-- explicit means the release paths never have to guess.
alter table booking_requests
  add column credit_held boolean not null default false;

-- Everything created before this migration held credit while it was open.
update booking_requests set credit_held = true where status in ('pending', 'countered');

-- ---------------------------------------------------------------------------
-- Hold bookkeeping
-- ---------------------------------------------------------------------------
create or replace function release_request_hold(p_request booking_requests, p_memo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not p_request.credit_held then
    return;
  end if;
  perform apply_credit(
    p_request.student_id, 'hold_release', 0, -p_request.total_minutes,
    p_request.id, null, null, p_memo
  );
  update booking_requests set credit_held = false where id = p_request.id;
end;
$$;

-- Rewritten to go through release_request_hold, so a request without a hold
-- (a counter-offer awaiting the student) is a no-op rather than an error.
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

  perform release_request_hold(v_request, '수업 신청 철회');

  update booking_requests set status = 'withdrawn', responded_at = now()
   where id = p_request_id returning * into v_request;
  return v_request;
end;
$$;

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
    perform release_request_hold(v_request, '응답 기한 만료');
    update booking_requests set status = 'expired', responded_at = now() where id = v_request.id;
    perform notify_user(
      case when v_request.proposed_by = v_request.student_id
           then v_request.student_id else v_request.teacher_id end,
      'booking_expired', '수업 신청이 만료되었습니다',
      '기한 내에 응답이 없어 예약된 시간이 반환되었습니다.', '/lessons'
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Recreated so a submitted request records that it is holding credit; the
-- release paths above key off that flag rather than the request's status.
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
    total_minutes, student_note, proposed_by, expires_at, credit_held
  ) values (
    v_student, p_teacher_id, p_duration_minutes, p_weeks, p_start_date, p_slots,
    v_total, p_note, v_student, v_expires, true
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

-- ---------------------------------------------------------------------------
-- Materialising an agreed schedule
-- ---------------------------------------------------------------------------
-- Shared by "teacher accepts" and "student accepts the counter-offer": spend
-- the credit and create the lessons, or roll the whole thing back.
create or replace function confirm_booking(p_request booking_requests)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_available int;
begin
  if p_request.credit_held then
    perform apply_credit(
      p_request.student_id, 'lesson_charge',
      -p_request.total_minutes, -p_request.total_minutes,
      p_request.id, null, null, '수업 확정 차감'
    );
    update booking_requests set credit_held = false where id = p_request.id;
  else
    -- A counter-offer never held anything, so check the balance now.
    select balance_minutes - reserved_minutes into v_available
      from wallets where student_id = p_request.student_id for update;
    if coalesce(v_available, 0) < p_request.total_minutes then
      raise exception
        'INSUFFICIENT_CREDIT: 잔여 수업시간이 부족합니다 (필요 %분, 사용가능 %분)',
        p_request.total_minutes, coalesce(v_available, 0) using errcode = 'P0001';
    end if;
    perform apply_credit(
      p_request.student_id, 'lesson_charge', -p_request.total_minutes, 0,
      p_request.id, null, null, '수업 확정 차감'
    );
  end if;

  begin
    insert into lessons (booking_request_id, student_id, teacher_id, starts_at, duration_minutes)
    select p_request.id, p_request.student_id, p_request.teacher_id, o.starts_at,
           p_request.duration_minutes
      from expand_weekly_plan(p_request.start_date, p_request.slots, p_request.weeks) o;
  exception when exclusion_violation then
    raise exception 'SLOT_CONFLICT: 해당 시간에 이미 다른 수업이 확정되어 있습니다'
      using errcode = 'P0001';
  end;
end;
$$;

create or replace function respond_to_booking_request(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
) returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_request booking_requests;
  v_teacher_name text;
begin
  select * into v_request from booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업 신청을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_request.teacher_id <> v_actor and not is_master(v_actor) then
    raise exception 'NOT_AUTHORIZED: 해당 신청에 응답할 권한이 없습니다' using errcode = 'P0001';
  end if;
  -- A countered request is the teacher's own proposal; the student answers it.
  if v_request.status <> 'pending' then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 신청입니다', v_request.status using errcode = 'P0001';
  end if;
  if now() >= v_request.expires_at then
    raise exception 'EXPIRED: 응답 기한이 지난 신청입니다' using errcode = 'P0001';
  end if;

  select full_name into v_teacher_name from profiles where id = v_request.teacher_id;

  if p_accept then
    perform confirm_booking(v_request);
    update booking_requests
       set status = 'accepted', teacher_note = p_note, responded_at = now()
     where id = p_request_id returning * into v_request;

    perform notify_user(
      v_request.student_id, 'booking_accepted',
      format('%s 선생님이 수업을 수락했습니다', v_teacher_name),
      format('%s분 수업 %s회가 확정되었습니다.',
             v_request.duration_minutes,
             jsonb_array_length(v_request.slots) * v_request.weeks),
      '/lessons'
    );
  else
    perform release_request_hold(v_request, '수업 신청 거절');
    update booking_requests
       set status = 'declined', teacher_note = p_note, responded_at = now()
     where id = p_request_id returning * into v_request;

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

-- ---------------------------------------------------------------------------
-- The counter-offer itself
-- ---------------------------------------------------------------------------
create or replace function counter_booking_request(
  p_request_id uuid,
  p_duration_minutes int,
  p_weeks int,
  p_start_date date,
  p_slots jsonb,
  p_note text default null
) returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_original booking_requests;
  v_counter booking_requests;
  v_total int;
  v_first timestamptz;
  v_bad timestamptz;
  v_teacher_name text;
begin
  select * into v_original from booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: 수업 신청을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_original.teacher_id <> v_actor then
    raise exception 'NOT_AUTHORIZED: 담당 선생님만 대안을 제안할 수 있습니다' using errcode = 'P0001';
  end if;
  if v_original.status <> 'pending' then
    raise exception 'ILLEGAL_TRANSITION: 이미 % 상태인 신청입니다', v_original.status using errcode = 'P0001';
  end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 12 then
    raise exception 'INVALID_WEEKS: 수업 기간은 1~12주여야 합니다' using errcode = 'P0001';
  end if;

  perform validate_plan_slots(p_slots, p_duration_minutes);
  v_total := jsonb_array_length(p_slots) * p_duration_minutes * p_weeks;

  select min(starts_at) into v_first
    from expand_weekly_plan(p_start_date, p_slots, p_weeks);
  if v_first is null or v_first <= now() then
    raise exception 'INVALID_SLOT: 이미 지난 시간은 제안할 수 없습니다' using errcode = 'P0001';
  end if;

  -- The teacher's own proposal must fit their own calendar.
  select o.starts_at into v_bad
    from expand_weekly_plan(p_start_date, p_slots, p_weeks) o
    join lessons l
      on l.status in ('scheduled', 'live')
     and (l.teacher_id = v_original.teacher_id or l.student_id = v_original.student_id)
     and tstzrange(l.starts_at, l.ends_at)
         && tstzrange(o.starts_at, o.starts_at + make_interval(mins => p_duration_minutes))
   limit 1;
  if v_bad is not null then
    raise exception 'SLOT_CONFLICT: 제안한 시간에 이미 다른 수업이 있습니다 (%)', v_bad
      using errcode = 'P0001';
  end if;

  -- The original request is answered, and its hold goes back to the student —
  -- nothing is reserved again until the student accepts the alternative.
  perform release_request_hold(v_original, '선생님이 대안을 제안함');
  update booking_requests
     set status = 'declined', teacher_note = p_note, responded_at = now()
   where id = v_original.id;

  insert into booking_requests (
    student_id, teacher_id, duration_minutes, weeks, start_date, slots,
    total_minutes, status, teacher_note, counter_of, proposed_by, expires_at, credit_held
  ) values (
    v_original.student_id, v_original.teacher_id, p_duration_minutes, p_weeks,
    p_start_date, p_slots, v_total, 'countered', p_note, v_original.id,
    v_original.teacher_id, least(now() + interval '48 hours', v_first), false
  ) returning * into v_counter;

  select full_name into v_teacher_name from profiles where id = v_original.teacher_id;
  perform notify_user(
    v_original.student_id, 'booking_countered',
    format('%s 선생님이 다른 시간을 제안했습니다', v_teacher_name),
    coalesce(p_note, '제안된 시간을 확인해 주세요.'),
    '/lessons?tab=requests'
  );

  return v_counter;
end;
$$;

-- The student's side of a counter-offer.
create or replace function respond_to_counter_offer(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
) returns booking_requests language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_request booking_requests;
  v_student_name text;
begin
  select * into v_request from booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: 제안을 찾을 수 없습니다' using errcode = 'P0001';
  end if;
  if v_request.student_id <> v_actor then
    raise exception 'NOT_AUTHORIZED: 본인에게 온 제안만 응답할 수 있습니다' using errcode = 'P0001';
  end if;
  if v_request.status <> 'countered' then
    raise exception 'ILLEGAL_TRANSITION: 응답할 수 있는 제안이 아닙니다' using errcode = 'P0001';
  end if;
  if now() >= v_request.expires_at then
    raise exception 'EXPIRED: 응답 기한이 지난 제안입니다' using errcode = 'P0001';
  end if;

  select full_name into v_student_name from profiles where id = v_request.student_id;

  if p_accept then
    perform confirm_booking(v_request);
    update booking_requests
       set status = 'accepted', student_note = coalesce(p_note, student_note), responded_at = now()
     where id = p_request_id returning * into v_request;
    perform notify_user(
      v_request.teacher_id, 'booking_accepted',
      format('%s 학생이 제안한 시간을 수락했습니다', v_student_name),
      format('%s분 수업 %s회가 확정되었습니다.',
             v_request.duration_minutes,
             jsonb_array_length(v_request.slots) * v_request.weeks),
      '/teacher/schedule'
    );
  else
    update booking_requests
       set status = 'declined', student_note = coalesce(p_note, student_note), responded_at = now()
     where id = p_request_id returning * into v_request;
    perform notify_user(
      v_request.teacher_id, 'booking_declined',
      format('%s 학생이 제안을 거절했습니다', v_student_name),
      coalesce(p_note, null), '/teacher/requests'
    );
  end if;

  return v_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- Master credit adjustment
-- ---------------------------------------------------------------------------
-- Goodwill credit and manual corrections. Every change still lands in the
-- ledger, so the wallet can always be reconciled.
create or replace function adjust_student_credit(
  p_student uuid,
  p_delta_minutes int,
  p_memo text
) returns wallets language plpgsql security definer set search_path = public as $$
declare
  v_wallet wallets;
begin
  if not is_master() then
    raise exception 'NOT_AUTHORIZED: 관리자만 수업시간을 조정할 수 있습니다' using errcode = 'P0001';
  end if;
  if p_delta_minutes = 0 or p_delta_minutes % 30 <> 0 then
    raise exception 'INVALID_INPUT: 조정은 30분 단위의 0이 아닌 값이어야 합니다' using errcode = 'P0001';
  end if;
  if p_memo is null or length(btrim(p_memo)) = 0 then
    raise exception 'INVALID_INPUT: 조정 사유를 입력해 주세요' using errcode = 'P0001';
  end if;
  if not exists (select 1 from profiles where id = p_student and role = 'student') then
    raise exception 'NOT_FOUND: 학생 계정을 찾을 수 없습니다' using errcode = 'P0001';
  end if;

  v_wallet := apply_credit(
    p_student, 'admin_adjustment', p_delta_minutes, 0, null, null, null, btrim(p_memo)
  );

  perform notify_user(
    p_student, 'credit_adjustment',
    case when p_delta_minutes > 0 then '수업시간이 추가되었습니다' else '수업시간이 조정되었습니다' end,
    format('%s%s분 · %s', case when p_delta_minutes > 0 then '+' else '' end, p_delta_minutes, btrim(p_memo)),
    '/wallet'
  );

  return v_wallet;
end;
$$;

revoke all on function release_request_hold(booking_requests, text) from public, anon, authenticated;
revoke all on function confirm_booking(booking_requests) from public, anon, authenticated;
grant execute on function counter_booking_request(uuid, int, int, date, jsonb, text) to authenticated;
grant execute on function respond_to_counter_offer(uuid, boolean, text) to authenticated;
grant execute on function adjust_student_credit(uuid, int, text) to authenticated;
