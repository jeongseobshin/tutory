-- Tutory — row level security.
-- Nothing is writable directly when money or scheduling is involved; those paths
-- go through the SECURITY DEFINER functions in 0002.

alter table profiles              enable row level security;
alter table teacher_profiles      enable row level security;
alter table teacher_availability  enable row level security;
alter table student_teachers      enable row level security;
alter table wallets               enable row level security;
alter table credit_ledger         enable row level security;
alter table payment_orders        enable row level security;
alter table booking_requests      enable row level security;
alter table lessons               enable row level security;
alter table lesson_messages       enable row level security;
alter table message_receipts      enable row level security;
alter table message_reactions     enable row level security;
alter table lesson_feedback       enable row level security;
alter table lesson_reviews        enable row level security;
alter table webrtc_signals        enable row level security;
alter table payouts               enable row level security;
alter table payout_lessons        enable row level security;
alter table notifications         enable row level security;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
-- A student's personal details are visible to themselves, to the master, and to
-- teachers they have actually booked or followed. Teacher profiles are public to
-- signed-in users because the catalogue needs them.
create policy profiles_select on profiles for select to authenticated
using (
  id = auth.uid()
  or role = 'teacher'
  or is_master()
  or exists (select 1 from student_teachers st
              where (st.student_id = profiles.id and st.teacher_id = auth.uid())
                 or (st.teacher_id = profiles.id and st.student_id = auth.uid()))
  or exists (select 1 from lessons l
              where (l.student_id = profiles.id and l.teacher_id = auth.uid())
                 or (l.teacher_id = profiles.id and l.student_id = auth.uid()))
  or exists (select 1 from booking_requests r
              where (r.student_id = profiles.id and r.teacher_id = auth.uid())
                 or (r.teacher_id = profiles.id and r.student_id = auth.uid()))
);

create policy profiles_update_own on profiles for update to authenticated
using (id = auth.uid() or is_master())
with check (id = auth.uid() or is_master());

-- Nobody promotes themselves. Only the master may change a role.
-- Deliberately SECURITY INVOKER: is_client_write() reads the effective role,
-- which a definer function would mask with the function owner's.
create or replace function guard_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
  if not is_client_write() then return new; end if;
  if new.role is distinct from old.role and not is_master() then
    raise exception 'NOT_AUTHORIZED: 역할은 관리자만 변경할 수 있습니다' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger profiles_guard_role before update on profiles
  for each row execute function guard_profile_role();

-- ---------------------------------------------------------------------------
-- Teacher catalogue
-- ---------------------------------------------------------------------------
create policy teacher_profiles_select on teacher_profiles for select to authenticated
using (is_published or id = auth.uid() or is_master());

create policy teacher_profiles_update on teacher_profiles for update to authenticated
using (id = auth.uid() or is_master())
with check (id = auth.uid() or is_master());

create policy teacher_profiles_insert on teacher_profiles for insert to authenticated
with check (id = auth.uid() or is_master());

-- The payout rate is the master's lever, not the teacher's.
-- Deliberately SECURITY INVOKER: is_client_write() reads the effective role,
-- which a definer function would mask with the function owner's.
create or replace function guard_teacher_payout_rate()
returns trigger language plpgsql set search_path = public as $$
begin
  if not is_client_write() then return new; end if;
  if new.payout_krw_per_hour is distinct from old.payout_krw_per_hour and not is_master() then
    raise exception 'NOT_AUTHORIZED: 정산 단가는 관리자만 변경할 수 있습니다' using errcode = 'P0001';
  end if;
  -- Cached aggregates are maintained by triggers, never by the client.
  new.rating_avg := old.rating_avg;
  new.rating_count := old.rating_count;
  new.lessons_taught := old.lessons_taught;
  return new;
end;
$$;
create trigger teacher_profiles_guard before update on teacher_profiles
  for each row execute function guard_teacher_payout_rate();

create policy availability_select on teacher_availability for select to authenticated using (true);
create policy availability_write on teacher_availability for all to authenticated
using (teacher_id = auth.uid() or is_master())
with check (teacher_id = auth.uid() or is_master());

-- ---------------------------------------------------------------------------
-- Following
-- ---------------------------------------------------------------------------
create policy student_teachers_select on student_teachers for select to authenticated
using (student_id = auth.uid() or teacher_id = auth.uid() or is_master());

create policy student_teachers_insert on student_teachers for insert to authenticated
with check (student_id = auth.uid());

create policy student_teachers_delete on student_teachers for delete to authenticated
using (student_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Money: read-only to clients
-- ---------------------------------------------------------------------------
create policy wallets_select on wallets for select to authenticated
using (student_id = auth.uid() or is_master());

create policy ledger_select on credit_ledger for select to authenticated
using (student_id = auth.uid() or is_master());

create policy orders_select on payment_orders for select to authenticated
using (student_id = auth.uid() or is_master());

-- ---------------------------------------------------------------------------
-- Booking and lessons
-- ---------------------------------------------------------------------------
create policy booking_requests_select on booking_requests for select to authenticated
using (student_id = auth.uid() or teacher_id = auth.uid() or is_master());

create policy lessons_select on lessons for select to authenticated
using (student_id = auth.uid() or teacher_id = auth.uid() or is_master());

-- The only field a client may edit directly is the lesson topic.
create policy lessons_update_topic on lessons for update to authenticated
using (teacher_id = auth.uid() or student_id = auth.uid())
with check (teacher_id = auth.uid() or student_id = auth.uid());

-- Deliberately SECURITY INVOKER: is_client_write() reads the effective role,
-- which a definer function would mask with the function owner's.
create or replace function guard_lesson_update()
returns trigger language plpgsql set search_path = public as $$
begin
  -- The lifecycle RPCs run as the function owner, so only a browser client
  -- writing straight to the table reaches the checks below.
  if not is_client_write() then return new; end if;
  if new.status is distinct from old.status
     or new.starts_at is distinct from old.starts_at
     or new.duration_minutes is distinct from old.duration_minutes
     or new.actual_minutes is distinct from old.actual_minutes
     or new.refunded_minutes is distinct from old.refunded_minutes
     or new.started_at is distinct from old.started_at
     or new.ended_at is distinct from old.ended_at then
    raise exception 'NOT_AUTHORIZED: 수업 상태는 앱의 수업 기능을 통해서만 변경할 수 있습니다'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger lessons_guard before update on lessons
  for each row execute function guard_lesson_update();

-- ---------------------------------------------------------------------------
-- Classroom
-- ---------------------------------------------------------------------------
create policy messages_select on lesson_messages for select to authenticated
using (can_access_lesson(lesson_id));

create policy messages_insert on lesson_messages for insert to authenticated
with check (
  sender_id = auth.uid()
  and kind <> 'system'
  and exists (
    select 1 from lessons l
    where l.id = lesson_id and (l.student_id = auth.uid() or l.teacher_id = auth.uid())
  )
);

create policy messages_update_own on lesson_messages for update to authenticated
using (sender_id = auth.uid())
with check (sender_id = auth.uid());

create policy receipts_select on message_receipts for select to authenticated
using (exists (select 1 from lesson_messages m where m.id = message_id and can_access_lesson(m.lesson_id)));

create policy receipts_write on message_receipts for all to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (select 1 from lesson_messages m where m.id = message_id and can_access_lesson(m.lesson_id))
);

create policy reactions_select on message_reactions for select to authenticated
using (exists (select 1 from lesson_messages m where m.id = message_id and can_access_lesson(m.lesson_id)));

create policy reactions_write on message_reactions for all to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (select 1 from lesson_messages m where m.id = message_id and can_access_lesson(m.lesson_id))
);

create policy feedback_select on lesson_feedback for select to authenticated
using (can_access_lesson(lesson_id));

create policy feedback_write on lesson_feedback for all to authenticated
using (teacher_id = auth.uid() or is_master())
with check (
  (teacher_id = auth.uid() or is_master())
  and exists (select 1 from lessons l where l.id = lesson_id and l.teacher_id = lesson_feedback.teacher_id)
);

create policy reviews_select on lesson_reviews for select to authenticated using (true);

create policy reviews_insert on lesson_reviews for insert to authenticated
with check (
  student_id = auth.uid()
  and exists (
    select 1 from lessons l
    where l.id = lesson_id and l.student_id = auth.uid()
      and l.teacher_id = lesson_reviews.teacher_id
      and l.status = 'completed'
  )
);

create policy reviews_update_own on lesson_reviews for update to authenticated
using (student_id = auth.uid()) with check (student_id = auth.uid());

-- Signalling: you may only read what was addressed to you.
create policy signals_select on webrtc_signals for select to authenticated
using (recipient_id = auth.uid());

create policy signals_insert on webrtc_signals for insert to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from lessons l
    where l.id = lesson_id
      and (l.student_id = auth.uid() or l.teacher_id = auth.uid())
      and (l.student_id = recipient_id or l.teacher_id = recipient_id)
      and recipient_id <> auth.uid()
  )
);

create policy signals_delete on webrtc_signals for delete to authenticated
using (recipient_id = auth.uid() or sender_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Payouts and notifications
-- ---------------------------------------------------------------------------
create policy payouts_select on payouts for select to authenticated
using (teacher_id = auth.uid() or is_master());

create policy payout_lessons_select on payout_lessons for select to authenticated
using (exists (select 1 from payouts p where p.id = payout_id and (p.teacher_id = auth.uid() or is_master())));

create policy notifications_select on notifications for select to authenticated
using (user_id = auth.uid());

create policy notifications_update on notifications for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table lesson_messages;
alter publication supabase_realtime add table lesson_feedback;
alter publication supabase_realtime add table webrtc_signals;
alter publication supabase_realtime add table lessons;
alter publication supabase_realtime add table notifications;
alter publication supabase_realtime add table booking_requests;
alter publication supabase_realtime add table message_reactions;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- Table privileges are the coarse gate; the policies above are the fine one.
-- A table the client never writes to directly is granted SELECT only.
grant select on
  profiles, teacher_profiles, teacher_availability, student_teachers,
  wallets, credit_ledger, payment_orders, booking_requests, lessons,
  lesson_messages, message_receipts, message_reactions, lesson_feedback,
  lesson_reviews, webrtc_signals, payouts, payout_lessons, notifications
to authenticated;

grant update on profiles, lessons, notifications to authenticated;
grant insert, update on teacher_profiles to authenticated;
grant insert, update, delete on teacher_availability to authenticated;
grant insert, delete on student_teachers to authenticated;
grant insert, update on lesson_messages to authenticated;
grant insert, update, delete on message_receipts, message_reactions to authenticated;
grant insert, update, delete on lesson_feedback to authenticated;
grant insert, update on lesson_reviews to authenticated;
grant insert, delete on webrtc_signals to authenticated;
grant usage on sequence credit_ledger_id_seq, webrtc_signals_id_seq to authenticated;

-- Wallets, the ledger, payment orders, booking requests and payouts are written
-- only by the SECURITY DEFINER functions above.

-- Server-side only: crediting a wallet must not depend on a browser session
-- surviving the redirect back from the payment gateway.
grant execute on function confirm_topup_order(uuid, text, text, jsonb) to service_role;
grant execute on function fail_topup_order(uuid, text) to service_role;
grant execute on function expire_booking_requests() to service_role;
grant execute on function purge_stale_signals() to service_role;

revoke all on function apply_credit(uuid, ledger_reason, int, int, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function confirm_topup_order(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function fail_topup_order(uuid, text) from public, anon, authenticated;
revoke all on function notify_user(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function expire_booking_requests() from public, anon, authenticated;
revoke all on function purge_stale_signals() from public, anon, authenticated;

grant execute on function create_topup_order(int, payment_method, text, text) to authenticated;
grant execute on function submit_booking_request(uuid, int, int, date, jsonb, text) to authenticated;
grant execute on function respond_to_booking_request(uuid, boolean, text) to authenticated;
grant execute on function withdraw_booking_request(uuid) to authenticated;
grant execute on function start_lesson(uuid) to authenticated;
grant execute on function end_lesson(uuid) to authenticated;
grant execute on function cancel_lesson(uuid, text) to authenticated;
grant execute on function mark_no_show(uuid) to authenticated;
grant execute on function generate_payouts(date, date) to authenticated;
grant execute on function set_payout_status(uuid, payout_status) to authenticated;
grant execute on function app_role(uuid) to authenticated;
grant execute on function is_master(uuid) to authenticated;
grant execute on function is_teacher(uuid) to authenticated;
grant execute on function can_access_lesson(uuid, uuid) to authenticated;
grant execute on function expand_weekly_plan(date, jsonb, int) to authenticated;
