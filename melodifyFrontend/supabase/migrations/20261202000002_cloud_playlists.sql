begin;

create table if not exists public.cloud_playlists (
  user_id uuid not null references auth.users (id) on delete cascade,
  playlist_id text not null check (char_length(playlist_id) > 0),
  updated_at timestamptz not null,
  -- A removal clears the playlist and reserves its ID against older backups.
  payload jsonb check (
    payload is null or (
      jsonb_typeof(payload) = 'object'
      and jsonb_typeof(payload -> 'tracks') is not distinct from 'array'
      and jsonb_typeof(payload -> 'name') is not distinct from 'string'
    )
  ),
  primary key (user_id, playlist_id)
);

alter table public.cloud_playlists enable row level security;
revoke all on public.cloud_playlists from public, anon, authenticated;
grant select on public.cloud_playlists to authenticated;

drop policy if exists cloud_playlists_select_own on public.cloud_playlists;
create policy cloud_playlists_select_own on public.cloud_playlists
  for select to authenticated using ((select auth.uid()) = user_id and payload is not null);

create or replace function public.sync_cloud_playlists(
  p_user_id uuid,
  p_playlists jsonb,
  p_removed_ids text[]
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Invalid playlist owner';
  end if;
  if jsonb_typeof(p_playlists) is distinct from 'array' or jsonb_array_length(p_playlists) > 25
      or p_removed_ids is null or cardinality(p_removed_ids) > 100 then
    raise invalid_parameter_value using message = 'Invalid playlist batch';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('melodify-playlists:' || p_user_id::text, 0));

  insert into public.cloud_playlists (user_id, playlist_id, updated_at, payload)
  select p_user_id, id, now(), null from (select distinct id from unnest(p_removed_ids) as id) removed
  on conflict (user_id, playlist_id) do update set updated_at = excluded.updated_at, payload = null
  where cloud_playlists.payload is not null;

  insert into public.cloud_playlists (user_id, playlist_id, updated_at, payload)
  select p_user_id, item ->> 'id', (item ->> 'updatedAt')::timestamptz, item
  from jsonb_array_elements(p_playlists) as item
  on conflict (user_id, playlist_id) do update set updated_at = excluded.updated_at, payload = excluded.payload
  where cloud_playlists.payload is not null and excluded.updated_at > cloud_playlists.updated_at;
end;
$$;

revoke all on function public.sync_cloud_playlists(uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.sync_cloud_playlists(uuid, jsonb, text[]) to authenticated;

commit;
