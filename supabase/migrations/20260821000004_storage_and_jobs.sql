-- Tutory — storage buckets and scheduled jobs.

-- ---------------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5 * 1024 * 1024,
   array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  -- Everything shared inside a classroom is private; the app hands out signed URLs.
  ('lesson-media', 'lesson-media', false, 50 * 1024 * 1024, null)
on conflict (id) do nothing;

-- Avatars: world-readable, owner-writable, path is `<user_id>/<filename>`.
create policy avatars_read on storage.objects for select
  using (bucket_id = 'avatars');

create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Lesson media: path is `<lesson_id>/<uuid>-<filename>`, readable only by the
-- two participants and the master.
create policy lesson_media_read on storage.objects for select to authenticated
  using (
    bucket_id = 'lesson-media'
    and can_access_lesson(((storage.foldername(name))[1])::uuid)
  );

create policy lesson_media_write on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lesson-media'
    and exists (
      select 1 from lessons l
      where l.id = ((storage.foldername(name))[1])::uuid
        and (l.student_id = auth.uid() or l.teacher_id = auth.uid())
    )
  );

create policy lesson_media_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'lesson-media'
    and owner = auth.uid()
  );

-- ---------------------------------------------------------------------------
-- Scheduled maintenance
-- ---------------------------------------------------------------------------
-- Requires the pg_cron extension (enable it in the Supabase dashboard first).
-- Both jobs are safe to run repeatedly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;

    perform cron.schedule(
      'tutory-expire-booking-requests',
      '*/10 * * * *',
      $job$ select expire_booking_requests(); $job$
    );

    perform cron.schedule(
      'tutory-purge-signals',
      '17 * * * *',
      $job$ select purge_stale_signals(); $job$
    );

    -- A lesson nobody ever joined is closed out an hour after its grace period.
    perform cron.schedule(
      'tutory-close-stale-lessons',
      '*/15 * * * *',
      $job$
        update lessons
           set status = 'no_show', ended_at = now()
         where status = 'scheduled'
           and starts_at + make_interval(mins => duration_minutes) + interval '1 hour' < now();
        update lessons
           set status = 'completed',
               ended_at = coalesce(ended_at, now()),
               actual_minutes = coalesce(actual_minutes, duration_minutes)
         where status = 'live'
           and starts_at + make_interval(mins => duration_minutes) + interval '1 hour' < now();
      $job$
    );
  end if;
end;
$$;
