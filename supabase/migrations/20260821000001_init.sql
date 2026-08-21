-- Tutory — video English tutoring platform
-- Core schema: identities, teacher catalogue, booking, lessons, chat, credits, payouts.

create extension if not exists "pgcrypto";
create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type user_role as enum ('student', 'teacher', 'master');

create type lesson_status as enum (
  'scheduled', 'live', 'completed', 'canceled_by_student', 'canceled_by_teacher', 'no_show'
);

create type booking_request_status as enum (
  'pending', 'countered', 'accepted', 'declined', 'withdrawn', 'expired'
);

create type ledger_reason as enum (
  'topup', 'booking_hold', 'hold_release', 'lesson_charge', 'cancel_refund', 'admin_adjustment'
);

create type payment_status as enum ('pending', 'paid', 'failed', 'canceled', 'refunded');

create type payment_method as enum ('card', 'bank_transfer', 'naverpay', 'kakaopay', 'tosspay', 'mock');

create type payout_status as enum ('draft', 'approved', 'paid');

create type feedback_kind as enum ('live', 'summary');

create type message_kind as enum ('text', 'image', 'video', 'audio', 'file', 'system');

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role user_role not null default 'student',
  full_name text not null default '',
  avatar_url text,
  -- IANA zone used to render every UTC timestamp for this user.
  timezone text not null default 'Asia/Seoul',
  country text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table teacher_profiles (
  id uuid primary key references profiles(id) on delete cascade,
  headline text not null default '',
  intro text not null default '',
  intro_video_url text,
  specialties text[] not null default '{}',
  teaches_languages text[] not null default '{English}',
  speaks_languages text[] not null default '{}',
  native_language text not null default 'English',
  years_experience int not null default 0 check (years_experience >= 0),
  -- What the master pays this teacher per taught hour, in KRW.
  payout_krw_per_hour int not null default 18000 check (payout_krw_per_hour >= 0),
  is_published boolean not null default false,
  rating_avg numeric(3,2) not null default 0,
  rating_count int not null default 0,
  lessons_taught int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Teacher's weekly availability, stored in UTC minutes-from-midnight.
create table teacher_availability (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_minute int not null check (start_minute between 0 and 1439),
  end_minute int not null check (end_minute between 1 and 1440),
  constraint availability_window_ordered check (end_minute > start_minute),
  unique (teacher_id, weekday, start_minute, end_minute)
);
create index on teacher_availability (teacher_id, weekday);

-- A student may follow many teachers ("내 선생님").
create table student_teachers (
  student_id uuid not null references profiles(id) on delete cascade,
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, teacher_id)
);
create index on student_teachers (teacher_id);

-- ---------------------------------------------------------------------------
-- Credits
-- ---------------------------------------------------------------------------
create table wallets (
  student_id uuid primary key references profiles(id) on delete cascade,
  balance_minutes int not null default 0 check (balance_minutes >= 0),
  reserved_minutes int not null default 0 check (reserved_minutes >= 0),
  updated_at timestamptz not null default now(),
  constraint wallet_hold_within_balance check (reserved_minutes <= balance_minutes)
);

create table credit_ledger (
  id bigserial primary key,
  student_id uuid not null references profiles(id) on delete cascade,
  reason ledger_reason not null,
  delta_minutes int not null,
  delta_reserved_minutes int not null default 0,
  balance_after int not null,
  reserved_after int not null,
  booking_request_id uuid,
  lesson_id uuid,
  payment_order_id uuid,
  memo text,
  created_at timestamptz not null default now()
);
create index on credit_ledger (student_id, created_at desc);

create table payment_orders (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles(id) on delete cascade,
  hours int not null check (hours between 1 and 100),
  minutes int not null check (minutes > 0),
  amount_krw int not null check (amount_krw > 0),
  method payment_method not null,
  status payment_status not null default 'pending',
  provider text not null default 'mock',
  -- Provider-side identifiers, filled in once a real PG is wired up.
  provider_order_id text,
  provider_payment_key text,
  receipt_url text,
  failure_reason text,
  -- Guards against a double-confirm replaying the same top-up.
  idempotency_key text not null,
  raw_payload jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  canceled_at timestamptz,
  unique (student_id, idempotency_key)
);
create unique index payment_orders_provider_key_idx
  on payment_orders (provider, provider_payment_key)
  where provider_payment_key is not null;
create index on payment_orders (student_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------
create table booking_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles(id) on delete cascade,
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  duration_minutes int not null check (duration_minutes >= 30 and duration_minutes <= 240 and duration_minutes % 30 = 0),
  weeks int not null check (weeks between 1 and 12),
  start_date date not null,
  -- [{ "weekday": 1, "startMinute": 600 }, ...] in UTC.
  slots jsonb not null,
  total_minutes int not null check (total_minutes > 0),
  status booking_request_status not null default 'pending',
  student_note text,
  teacher_note text,
  -- Set when a teacher counter-offers; points at the request being replaced.
  counter_of uuid references booking_requests(id) on delete set null,
  proposed_by uuid not null references profiles(id) on delete cascade,
  expires_at timestamptz not null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint slots_is_array check (jsonb_typeof(slots) = 'array'),
  constraint slots_count check (jsonb_array_length(slots) between 1 and 7)
);
create index on booking_requests (teacher_id, status, created_at desc);
create index on booking_requests (student_id, status, created_at desc);
create index on booking_requests (status, expires_at);

create table lessons (
  id uuid primary key default gen_random_uuid(),
  booking_request_id uuid references booking_requests(id) on delete set null,
  student_id uuid not null references profiles(id) on delete cascade,
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  starts_at timestamptz not null,
  duration_minutes int not null check (duration_minutes >= 30 and duration_minutes % 30 = 0),
  -- Maintained by the lessons_set_ends_at trigger; a generated column cannot be
  -- used because timestamptz + interval is only STABLE, not IMMUTABLE.
  ends_at timestamptz not null default 'epoch',
  status lesson_status not null default 'scheduled',
  started_at timestamptz,
  ended_at timestamptz,
  actual_minutes int,
  -- Minutes returned to the student if this lesson was cancelled.
  refunded_minutes int not null default 0,
  topic text,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on lessons (student_id, starts_at desc);
create index on lessons (teacher_id, starts_at desc);
create index on lessons (status, starts_at);
create index on lessons (student_id, teacher_id, starts_at desc);

-- Two lessons for the same person may never overlap. Enforced for the live
-- statuses only, so a cancelled lesson frees its slot.
create or replace function lessons_set_ends_at()
returns trigger language plpgsql as $$
begin
  new.ends_at := new.starts_at + make_interval(mins => new.duration_minutes);
  return new;
end;
$$;
create trigger lessons_ends_at before insert or update of starts_at, duration_minutes on lessons
  for each row execute function lessons_set_ends_at();

alter table lessons add constraint lessons_no_teacher_overlap
  exclude using gist (
    teacher_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status in ('scheduled', 'live'));
alter table lessons add constraint lessons_no_student_overlap
  exclude using gist (
    student_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status in ('scheduled', 'live'));

-- ---------------------------------------------------------------------------
-- Classroom: chat, feedback, reviews, WebRTC signalling
-- ---------------------------------------------------------------------------
create table lesson_messages (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  sender_id uuid references profiles(id) on delete set null,
  kind message_kind not null default 'text',
  body text,
  -- Storage object path inside the private `lesson-media` bucket.
  attachment_path text,
  attachment_name text,
  attachment_mime text,
  attachment_size int,
  attachment_width int,
  attachment_height int,
  duration_seconds int,
  reply_to uuid references lesson_messages(id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint message_has_content check (
    kind = 'system'
    or (kind = 'text' and body is not null and length(btrim(body)) > 0)
    or (kind <> 'text' and attachment_path is not null)
  )
);
create index on lesson_messages (lesson_id, created_at);

create table message_receipts (
  message_id uuid not null references lesson_messages(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table message_reactions (
  message_id uuid not null references lesson_messages(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table lesson_feedback (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  kind feedback_kind not null default 'live',
  body text not null check (length(btrim(body)) > 0),
  -- Seconds since the lesson started, so the student can replay the moment.
  offset_seconds int check (offset_seconds >= 0),
  -- The phrase the student actually said, and the teacher's correction.
  quoted_text text,
  corrected_text text,
  pronunciation smallint check (pronunciation between 1 and 5),
  fluency smallint check (fluency between 1 and 5),
  grammar smallint check (grammar between 1 and 5),
  vocabulary smallint check (vocabulary between 1 and 5),
  homework text,
  new_vocabulary text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on lesson_feedback (lesson_id, created_at);
-- One wrap-up per lesson; live notes are unlimited.
create unique index lesson_feedback_one_summary_idx
  on lesson_feedback (lesson_id) where (kind = 'summary');

create table lesson_reviews (
  lesson_id uuid primary key references lessons(id) on delete cascade,
  student_id uuid not null references profiles(id) on delete cascade,
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
create index on lesson_reviews (teacher_id, created_at desc);

-- WebRTC offer/answer/ICE relay. Rows are consumed by the peer and swept by TTL.
create table webrtc_signals (
  id bigserial primary key,
  lesson_id uuid not null references lessons(id) on delete cascade,
  sender_id uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('offer', 'answer', 'ice', 'bye', 'renegotiate')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index on webrtc_signals (lesson_id, recipient_id, id);

-- ---------------------------------------------------------------------------
-- Payouts (master settles teachers)
-- ---------------------------------------------------------------------------
create table payouts (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references teacher_profiles(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  lesson_count int not null default 0,
  student_count int not null default 0,
  billable_minutes int not null default 0,
  payout_krw_per_hour int not null,
  gross_revenue_krw int not null default 0,
  amount_krw int not null default 0,
  platform_margin_krw int not null default 0,
  status payout_status not null default 'draft',
  memo text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  paid_at timestamptz,
  constraint payout_period_ordered check (period_end > period_start),
  unique (teacher_id, period_start, period_end)
);

create table payout_lessons (
  payout_id uuid not null references payouts(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  billable_minutes int not null,
  primary key (payout_id, lesson_id)
);
-- A lesson can only ever be settled once.
create unique index payout_lessons_unique_lesson_idx on payout_lessons (lesson_id);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc);
