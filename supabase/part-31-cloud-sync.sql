-- Dex Go Part 31 — Cloud Collection Sync
-- Run this once in Supabase Dashboard -> SQL Editor.
-- This table stores one private collection snapshot per authenticated user.

create table if not exists public.user_collections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  collection jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_collections_collection_is_array
    check (jsonb_typeof(collection) = 'array')
);

alter table public.user_collections enable row level security;

revoke all on table public.user_collections from anon, authenticated;

grant select, insert, update on table public.user_collections to authenticated;

drop policy if exists "Users can read their own collection" on public.user_collections;
create policy "Users can read their own collection"
on public.user_collections
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own collection" on public.user_collections;
create policy "Users can create their own collection"
on public.user_collections
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own collection" on public.user_collections;
create policy "Users can update their own collection"
on public.user_collections
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create index if not exists user_collections_user_id_idx
on public.user_collections(user_id);
