begin;

create table if not exists public.listening_events (
  id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  video_url text not null check (video_url ~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$'),
  played_at timestamptz not null,
  primary key (user_id, id)
);

create index if not exists listening_events_user_played_at_idx
  on public.listening_events (user_id, played_at desc);

alter table public.listening_events enable row level security;
revoke all on public.listening_events from public, anon, authenticated;
grant select, insert on public.listening_events to authenticated;

drop policy if exists listening_events_select_own on public.listening_events;
create policy listening_events_select_own on public.listening_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists listening_events_insert_own on public.listening_events;
create policy listening_events_insert_own on public.listening_events
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

commit;
