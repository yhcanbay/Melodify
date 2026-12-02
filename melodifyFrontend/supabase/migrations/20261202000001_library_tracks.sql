begin;

create table if not exists public.library_tracks (
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  video_url text generated always as ('https://www.youtube.com/watch?v=' || video_id) stored,
  title text not null check (char_length(title) between 1 and 512),
  primary key (user_id, video_id)
);

-- Keep only the ID of a removed video so an older library cannot add it again.
create table if not exists public.library_track_removals (
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  primary key (user_id, video_id)
);

alter table public.library_tracks enable row level security;
alter table public.library_track_removals enable row level security;
revoke all on public.library_tracks, public.library_track_removals from public, anon, authenticated;
grant select on public.library_tracks to authenticated;

drop policy if exists library_tracks_select_own on public.library_tracks;
create policy library_tracks_select_own on public.library_tracks
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.save_library_tracks(
  p_user_id uuid,
  p_tracks jsonb,
  p_readd boolean default false
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Invalid library owner';
  end if;
  if jsonb_typeof(p_tracks) is distinct from 'array' or jsonb_array_length(p_tracks) > 200 then
    raise invalid_parameter_value using message = 'Expected up to 200 library tracks';
  end if;

  -- Serialize mutations for one account, including requests from other devices.
  perform pg_advisory_xact_lock(hashtextextended('melodify-library:' || p_user_id::text, 0));

  if p_readd then
    delete from public.library_track_removals r
    using jsonb_to_recordset(p_tracks) as t(video_id text)
    where r.user_id = p_user_id and r.video_id = t.video_id;
  end if;

  insert into public.library_tracks (user_id, video_id, title)
  select p_user_id, t.video_id, t.title
  from jsonb_to_recordset(p_tracks) as t(video_id text, title text)
  where not exists (
    select 1 from public.library_track_removals r
    where r.user_id = p_user_id and r.video_id = t.video_id
  )
  on conflict (user_id, video_id) do nothing;
end;
$$;

create or replace function public.remove_library_tracks(p_user_id uuid, p_video_ids text[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Invalid library owner';
  end if;
  if p_video_ids is null or cardinality(p_video_ids) > 200 then
    raise invalid_parameter_value using message = 'Expected up to 200 video IDs';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('melodify-library:' || p_user_id::text, 0));

  insert into public.library_track_removals (user_id, video_id)
  select p_user_id, video_id from unnest(p_video_ids) as video_id
  on conflict (user_id, video_id) do nothing;

  delete from public.library_tracks
  where user_id = p_user_id and video_id = any(p_video_ids);
end;
$$;

revoke all on function public.save_library_tracks(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.remove_library_tracks(uuid, text[]) from public, anon, authenticated;
grant execute on function public.save_library_tracks(uuid, jsonb, boolean) to authenticated;
grant execute on function public.remove_library_tracks(uuid, text[]) to authenticated;

commit;
