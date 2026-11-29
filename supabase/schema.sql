-- Ghetto: un grupo privado con acceso mediante invitaciones de un solo uso.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  status text not null default 'Disponible' check (char_length(status) <= 60),
  role text not null default 'member' check (role in ('admin', 'member')),
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists status text not null default 'Disponible' check (char_length(status) <= 60);
alter table public.profiles add column if not exists avatar_path text;

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  redeemed_by uuid references public.profiles(id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1200),
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.messages add column if not exists attachments jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'messages_attachments_limit') then
    alter table public.messages add constraint messages_attachments_limit
      check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5);
  end if;
end;
$$;
create index if not exists messages_created_at_idx on public.messages(created_at desc);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)), 'member');
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
-- The trigger runs internally; clients must not call this SECURITY DEFINER function via RPC.
revoke all on function public.handle_new_user() from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.messages enable row level security;

revoke all on public.profiles, public.invites, public.messages from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, status, avatar_path) on public.profiles to authenticated;

drop policy if exists "active members update own display name" on public.profiles;
create policy "active members update own display name" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and is_active = true)
  with check (id = (select auth.uid()) and is_active = true);
grant select, insert on public.messages to authenticated;

drop policy if exists "members read profiles" on public.profiles;
drop policy if exists "active members read profiles" on public.profiles;
drop policy if exists "members read own or shared group profiles" on public.profiles;
drop policy if exists "members update own display name" on public.profiles;
create policy "active members update own display name" on public.profiles for update to authenticated using (id = (select auth.uid()) and is_active = true) with check (id = (select auth.uid()) and is_active = true);

drop policy if exists "members read messages" on public.messages;
create policy "active members read messages" on public.messages for select to authenticated using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));
drop policy if exists "members send as self" on public.messages;
create policy "active members send as self" on public.messages for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

-- Invitation rows are unavailable to browser clients; Netlify Functions use the service role.
revoke all on public.invites from anon, authenticated;
grant insert, select, update on public.invites to service_role;
do $
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

-- Multi-group chat model. Existing messages migrate into the first group.
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 200),
  avatar_path text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.groups add column if not exists avatar_path text;

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table public.messages add column if not exists group_id uuid references public.groups(id) on delete cascade;
create index if not exists group_members_user_idx on public.group_members(user_id, group_id);
create index if not exists messages_group_created_idx on public.messages(group_id, created_at desc);

insert into public.groups (name, description, created_by)
select 'Los de siempre', 'El grupo principal de Ghetto', (select p.id from public.profiles p where p.role = 'admin' and p.is_active order by p.created_at limit 1)
where not exists (select 1 from public.groups);

update public.messages m
set group_id = (select g.id from public.groups g order by g.created_at, g.id limit 1)
where m.group_id is null;

insert into public.group_members (group_id, user_id, role)
select g.id, p.id,
  case when p.id = g.created_by then 'owner' when p.role = 'admin' then 'admin' else 'member' end
from (select id, created_by from public.groups order by created_at, id limit 1) g
cross join public.profiles p
where p.is_active
on conflict (group_id, user_id) do nothing;

alter table public.messages alter column group_id set not null;

create or replace function public.is_active_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true)
$$;

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and p.role = 'admin')
$$;

create or replace function public.is_group_member(_group_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members gm join public.profiles p on p.id = gm.user_id where gm.group_id = _group_id and gm.user_id = (select auth.uid()) and p.is_active = true)
$$;

create or replace function public.can_manage_group(_group_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_app_admin()
    or exists (select 1 from public.groups g where g.id = _group_id and g.created_by = (select auth.uid()))
    or exists (select 1 from public.group_members gm where gm.group_id = _group_id and gm.user_id = (select auth.uid()) and gm.role in ('owner', 'admin'))
$$;

revoke execute on function public.is_active_member() from public, anon;
revoke execute on function public.is_app_admin() from public, anon;
revoke execute on function public.is_group_member(uuid) from public, anon;
revoke execute on function public.can_manage_group(uuid) from public, anon;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.can_manage_group(uuid) to authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

revoke all on public.groups, public.group_members from anon, authenticated;
grant select, insert, update on public.groups to authenticated;
grant delete on public.groups to authenticated;
grant select, insert, update, delete on public.group_members to authenticated;
grant select, insert on public.messages to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, status, avatar_path) on public.profiles to authenticated;

-- Profiles are visible only to the account owner, the global admin, or people
-- who share at least one group. This avoids exposing the whole member directory.
create policy "members read own or shared group profiles" on public.profiles for select to authenticated
  using (
    is_active = true
    and (
      id = (select auth.uid())
      or public.is_app_admin()
      or exists (
        select 1 from public.group_members gm
        where gm.user_id = profiles.id
          and public.is_group_member(gm.group_id)
      )
    )
  );

drop policy if exists "active members read groups" on public.groups;
create policy "active members read their groups" on public.groups for select to authenticated
  using (public.is_active_member() and (public.is_app_admin() or public.is_group_member(id)));
drop policy if exists "active members create groups" on public.groups;
create policy "active members create groups" on public.groups for insert to authenticated
  with check (public.is_active_member() and created_by = (select auth.uid()));
drop policy if exists "group admins edit groups" on public.groups;
create policy "group admins edit groups" on public.groups for update to authenticated
  using (public.is_active_member() and public.can_manage_group(id))
  with check (public.is_active_member() and public.can_manage_group(id));
drop policy if exists "group admins delete groups" on public.groups;
create policy "group admins delete groups" on public.groups for delete to authenticated
  using (public.is_active_member() and public.can_manage_group(id));

drop policy if exists "members read group members" on public.group_members;
create policy "members read group members" on public.group_members for select to authenticated
  using (public.is_active_member() and (user_id = (select auth.uid()) or public.is_app_admin() or public.is_group_member(group_id)));
drop policy if exists "group admins add members" on public.group_members;
create policy "group admins add members" on public.group_members for insert to authenticated
  with check (public.is_active_member() and public.can_manage_group(group_id));
drop policy if exists "group admins update members" on public.group_members;
create policy "group admins update members" on public.group_members for update to authenticated
  using (public.is_active_member() and public.can_manage_group(group_id))
  with check (public.is_active_member() and public.can_manage_group(group_id));
drop policy if exists "group admins remove members" on public.group_members;
create policy "group admins remove members" on public.group_members for delete to authenticated
  using (public.is_active_member() and public.can_manage_group(group_id));

drop policy if exists "members read messages" on public.messages;
drop policy if exists "active members read messages" on public.messages;
create policy "group members read messages" on public.messages for select to authenticated
  using (public.is_active_member() and (public.is_app_admin() or public.is_group_member(group_id)));
drop policy if exists "members send as self" on public.messages;
drop policy if exists "active members send as self" on public.messages;
create policy "group members send as self" on public.messages for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_active_member() and (public.is_app_admin() or public.is_group_member(group_id)));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'groups') then
    alter publication supabase_realtime add table public.groups;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_members') then
    alter publication supabase_realtime add table public.group_members;
  end if;
end;
$$;

-- Private profile images: signed URLs are shown only to active Ghetto members.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "active members read Ghetto avatars" on storage.objects;
create policy "active members read Ghetto avatars" on storage.objects for select to authenticated
  using (bucket_id='avatars' and public.is_active_member());
drop policy if exists "members upload own Ghetto avatar" on storage.objects;
create policy "members upload own Ghetto avatar" on storage.objects for insert to authenticated
  with check (bucket_id='avatars' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "members update own Ghetto avatar" on storage.objects;
create policy "members update own Ghetto avatar" on storage.objects for update to authenticated
  using (bucket_id='avatars' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text)
  with check (bucket_id='avatars' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "members delete own Ghetto avatar" on storage.objects;
create policy "members delete own Ghetto avatar" on storage.objects for delete to authenticated
  using (bucket_id='avatars' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text);

-- Private chat attachments. Files are limited to 10 MB and only become readable
-- after a message in a group the user belongs to references that exact path.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760, array[
  'image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain',
  'application/zip','application/x-zip-compressed','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'video/mp4','video/webm','audio/mpeg','audio/ogg','audio/wav','audio/webm'
])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "group members read Ghetto attachments" on storage.objects;
create policy "group members read Ghetto attachments" on storage.objects for select to authenticated
  using (
    bucket_id='attachments' and public.is_active_member() and exists (
      select 1 from public.messages m
      where m.attachments @> jsonb_build_array(jsonb_build_object('path', storage.objects.name))
        and (public.is_app_admin() or public.is_group_member(m.group_id))
    )
  );
drop policy if exists "members upload own Ghetto attachments" on storage.objects;
create policy "members upload own Ghetto attachments" on storage.objects for insert to authenticated
  with check (bucket_id='attachments' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "members delete own Ghetto attachments" on storage.objects;
create policy "members delete own Ghetto attachments" on storage.objects for delete to authenticated
  using (bucket_id='attachments' and public.is_active_member() and (storage.foldername(name))[1]=(select auth.uid())::text);

-- Private group images, visible only to members of that group.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-avatars', 'group-avatars', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "group members read Ghetto group images" on storage.objects;
create policy "group members read Ghetto group images" on storage.objects for select to authenticated
  using (bucket_id='group-avatars' and public.is_active_member() and exists (
    select 1 from public.groups g where g.avatar_path=storage.objects.name
      and (public.is_app_admin() or public.is_group_member(g.id))
  ));
drop policy if exists "group admins upload Ghetto group images" on storage.objects;
create policy "group admins upload Ghetto group images" on storage.objects for insert to authenticated
  with check (
    bucket_id='group-avatars' and public.is_active_member()
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_manage_group(((storage.foldername(name))[1])::uuid)
  );
drop policy if exists "group admins delete Ghetto group images" on storage.objects;
create policy "group admins delete Ghetto group images" on storage.objects for delete to authenticated
  using (
    bucket_id='group-avatars' and public.is_active_member()
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.can_manage_group(((storage.foldername(name))[1])::uuid)
  );

-- Legacy invite RPC retained for schema compatibility but disabled for API roles.
-- Netlify verifies the admin JWT, then inserts through its server-only service role.
create or replace function public.create_ghetto_invite(_code_hash text, _expires_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = actor_id and p.role = 'admin' and p.is_active = true
  ) then
    raise exception using errcode = '42501', message = 'not_admin';
  end if;
  if _code_hash !~ '^[0-9a-f]{64}$' or _expires_at <= now() or _expires_at > now() + interval '7 days 1 minute' then
    raise exception using errcode = '22023', message = 'invalid_invite';
  end if;
  insert into public.invites (code_hash, created_by, expires_at)
  values (_code_hash, actor_id, _expires_at);
end;
$$;
revoke all on function public.create_ghetto_invite(text, timestamptz) from public, anon, authenticated;
