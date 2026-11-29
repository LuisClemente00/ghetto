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


-- Chat avanzado, preferencias, notificaciones y presencia (Ghetto v19)
alter table public.messages add column if not exists reply_to_id uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.groups add column if not exists pinned_message_id uuid references public.messages(id) on delete set null;
alter table public.profiles add column if not exists last_seen_at timestamptz;
grant update (last_seen_at) on public.profiles to authenticated;

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','👍','😂','😮','😢','🔥')),
  created_at timestamptz not null default now(),
  primary key (message_id,user_id,emoji)
);
alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon,authenticated;
grant select,insert,delete on public.message_reactions to authenticated;
drop policy if exists "group members read reactions" on public.message_reactions;
create policy "group members read reactions" on public.message_reactions for select to authenticated using (exists(select 1 from public.messages m where m.id=message_id and public.is_active_member() and (public.is_app_admin() or public.is_group_member(m.group_id))));
drop policy if exists "members add own reactions" on public.message_reactions;
create policy "members add own reactions" on public.message_reactions for insert to authenticated with check (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_active_member() and (public.is_app_admin() or public.is_group_member(m.group_id))));
drop policy if exists "members remove own reactions" on public.message_reactions;
create policy "members remove own reactions" on public.message_reactions for delete to authenticated using (user_id=(select auth.uid()) and public.is_active_member());

create table if not exists public.group_user_settings (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_muted boolean not null default false,
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time not null default '23:00',
  quiet_hours_end time not null default '08:00',
  read_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (group_id,user_id)
);
alter table public.group_user_settings enable row level security;
revoke all on public.group_user_settings from anon,authenticated;
grant select,insert,update,delete on public.group_user_settings to authenticated;
drop policy if exists "members manage own group settings" on public.group_user_settings;
create policy "members manage own group settings" on public.group_user_settings for all to authenticated using (user_id=(select auth.uid()) and public.is_active_member() and (public.is_app_admin() or public.is_group_member(group_id))) with check (user_id=(select auth.uid()) and public.is_active_member() and (public.is_app_admin() or public.is_group_member(group_id)));

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check(type in ('message','mention','group_added','admin')),
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user_created_idx on public.notifications(user_id,created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon,authenticated;
grant select,update on public.notifications to authenticated;
drop policy if exists "users read own notifications" on public.notifications;
create policy "users read own notifications" on public.notifications for select to authenticated using(user_id=(select auth.uid()) and public.is_active_member());
drop policy if exists "users mark own notifications read" on public.notifications;
create policy "users mark own notifications read" on public.notifications for update to authenticated using(user_id=(select auth.uid()) and public.is_active_member()) with check(user_id=(select auth.uid()) and public.is_active_member());

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon,authenticated;
grant select,insert,update,delete on public.push_subscriptions to authenticated;
drop policy if exists "users manage own push subscriptions" on public.push_subscriptions;
create policy "users manage own push subscriptions" on public.push_subscriptions for all to authenticated using(user_id=(select auth.uid()) and public.is_active_member()) with check(user_id=(select auth.uid()) and public.is_active_member());

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  target_user_id uuid references public.profiles(id) on delete set null,
  group_id uuid references public.groups(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_logs_created_idx on public.activity_logs(created_at desc);
alter table public.activity_logs enable row level security;
revoke all on public.activity_logs from anon,authenticated;
grant select,insert on public.activity_logs to service_role;

create or replace function public.ghetto_notify_new_message()
returns trigger language plpgsql security definer set search_path='' as $$
declare sender_name text; recipient record; notification_type text;
begin
  select p.display_name into sender_name from public.profiles p where p.id=new.user_id;
  for recipient in select gm.user_id,p.display_name from public.group_members gm join public.profiles p on p.id=gm.user_id and p.is_active=true where gm.group_id=new.group_id and gm.user_id<>new.user_id loop
    notification_type:=case when position(lower('@'||recipient.display_name) in lower(coalesce(new.content,'')))>0 then 'mention' else 'message' end;
    insert into public.notifications(user_id,group_id,message_id,actor_id,type,title,body) values(recipient.user_id,new.group_id,new.id,new.user_id,notification_type,case when notification_type='mention' then coalesce(sender_name,'Alguien')||' te ha mencionado' else coalesce(sender_name,'Nuevo mensaje') end,left(coalesce(new.content,'Ha compartido un archivo'),160));
  end loop;
  return new;
end;
$$;
revoke all on function public.ghetto_notify_new_message() from public,anon,authenticated;
drop trigger if exists ghetto_message_notifications on public.messages;
create trigger ghetto_message_notifications after insert on public.messages for each row execute function public.ghetto_notify_new_message();

create or replace function public.ghetto_notify_group_added()
returns trigger language plpgsql security definer set search_path='' as $$
declare group_name text;
begin
  select g.name into group_name from public.groups g where g.id=new.group_id;
  insert into public.notifications(user_id,group_id,actor_id,type,title,body) values(new.user_id,new.group_id,(select auth.uid()),'group_added','Te han añadido a un grupo',coalesce(group_name,'Un grupo de Ghetto'));
  return new;
end;
$$;
revoke all on function public.ghetto_notify_group_added() from public,anon,authenticated;
drop trigger if exists ghetto_group_added_notification on public.group_members;
create trigger ghetto_group_added_notification after insert on public.group_members for each row execute function public.ghetto_notify_group_added();

do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='message_reactions') then alter publication supabase_realtime add table public.message_reactions; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then alter publication supabase_realtime add table public.notifications; end if;
end $$;


-- Hardening added after the initial v19 rollout.
create unique index if not exists notifications_message_user_unique
on public.notifications(user_id,message_id) where message_id is not null;

create or replace function public.ghetto_log_group_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare action_name text; target uuid; gid uuid; actor uuid;
begin
  actor := (select auth.uid());
  if tg_table_name='groups' then
    gid := case when tg_op='DELETE' then old.id else new.id end;
    action_name := case when tg_op='INSERT' then 'group_created' when tg_op='DELETE' then 'group_deleted' else 'group_updated' end;
    insert into public.activity_logs(actor_id,group_id,action,details)
    values(actor,gid,action_name,jsonb_build_object('name',case when tg_op='DELETE' then old.name else new.name end));
  else
    gid := case when tg_op='DELETE' then old.group_id else new.group_id end;
    target := case when tg_op='DELETE' then old.user_id else new.user_id end;
    action_name := case when tg_op='INSERT' then 'member_added' else 'member_removed' end;
    insert into public.activity_logs(actor_id,target_user_id,group_id,action,details)
    values(actor,target,gid,action_name,'{}'::jsonb);
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function public.ghetto_log_group_activity() from public,anon,authenticated;
drop trigger if exists ghetto_log_group_changes on public.groups;
create trigger ghetto_log_group_changes after insert or update of name,description or delete on public.groups for each row execute function public.ghetto_log_group_activity();
drop trigger if exists ghetto_log_member_changes on public.group_members;
create trigger ghetto_log_member_changes after insert or delete on public.group_members for each row execute function public.ghetto_log_group_activity();

create or replace function public.ghetto_notify_new_message()
returns trigger language plpgsql security definer set search_path='' as $$
declare sender_name text; recipient record; notification_type text;
begin
  select p.display_name into sender_name from public.profiles p where p.id=new.user_id;
  for recipient in select gm.user_id,p.display_name from public.group_members gm join public.profiles p on p.id=gm.user_id and p.is_active=true where gm.group_id=new.group_id and gm.user_id<>new.user_id loop
    notification_type:=case when position(lower('@'||recipient.display_name) in lower(coalesce(new.content,'')))>0 then 'mention' else 'message' end;
    insert into public.notifications(user_id,group_id,message_id,actor_id,type,title,body)
    values(recipient.user_id,new.group_id,new.id,new.user_id,notification_type,case when notification_type='mention' then coalesce(sender_name,'Alguien')||' te ha mencionado' else coalesce(sender_name,'Nuevo mensaje') end,left(coalesce(new.content,'Ha compartido un archivo'),160))
    on conflict do nothing;
  end loop;
  return new;
end;
$$;

-- Private typing-presence channels: only active members of the named group may join.
drop policy if exists "ghetto group members can read typing presence" on realtime.messages;
create policy "ghetto group members can read typing presence" on realtime.messages
for select to authenticated using (
  extension='presence' and (select realtime.topic()) like 'ghetto-typing:%'
  and exists(select 1 from public.group_members gm where gm.group_id=split_part((select realtime.topic()),':',2)::uuid and gm.user_id=(select auth.uid()))
  and public.is_active_member()
);
drop policy if exists "ghetto group members can publish typing presence" on realtime.messages;
create policy "ghetto group members can publish typing presence" on realtime.messages
for insert to authenticated with check (
  extension='presence' and (select realtime.topic()) like 'ghetto-typing:%'
  and exists(select 1 from public.group_members gm where gm.group_id=split_part((select realtime.topic()),':',2)::uuid and gm.user_id=(select auth.uid()))
  and public.is_active_member()
);


-- Cover foreign keys used by joins, cascades and notification lookups.
create index if not exists activity_logs_actor_idx on public.activity_logs(actor_id);
create index if not exists activity_logs_group_idx on public.activity_logs(group_id);
create index if not exists activity_logs_target_user_idx on public.activity_logs(target_user_id);
create index if not exists group_user_settings_user_idx on public.group_user_settings(user_id);
create index if not exists groups_created_by_idx on public.groups(created_by);
create index if not exists groups_pinned_message_idx on public.groups(pinned_message_id);
create index if not exists invites_created_by_idx on public.invites(created_by);
create index if not exists invites_redeemed_by_idx on public.invites(redeemed_by);
create index if not exists message_reactions_user_idx on public.message_reactions(user_id);
create index if not exists messages_reply_to_idx on public.messages(reply_to_id);
create index if not exists messages_user_idx on public.messages(user_id);
create index if not exists notifications_actor_idx on public.notifications(actor_id);
create index if not exists notifications_group_idx on public.notifications(group_id);
create index if not exists notifications_message_idx on public.notifications(message_id);


-- Service-role-only helper used to clean Storage ownership before deleting an Auth user.
create or replace function public.ghetto_user_storage_objects(_user_id uuid)
returns table(bucket_id text,name text)
language sql security definer set search_path='' as $$
  select o.bucket_id,o.name from storage.objects o where o.owner=_user_id;
$$;
revoke all on function public.ghetto_user_storage_objects(uuid) from public,anon,authenticated;
grant execute on function public.ghetto_user_storage_objects(uuid) to service_role;


-- Keep reactions and group-linked notifications scoped to current group membership.
drop policy if exists "members remove own reactions" on public.message_reactions;
create policy "members remove own reactions" on public.message_reactions for delete to authenticated using (
  user_id=(select auth.uid()) and public.is_active_member()
  and exists(select 1 from public.messages m where m.id=message_id and (public.is_app_admin() or public.is_group_member(m.group_id)))
);
drop policy if exists "users read own notifications" on public.notifications;
create policy "users read own notifications" on public.notifications for select to authenticated using (
  user_id=(select auth.uid()) and public.is_active_member()
  and (group_id is null or public.is_app_admin() or public.is_group_member(group_id))
);
drop policy if exists "users mark own notifications read" on public.notifications;
create policy "users mark own notifications read" on public.notifications for update to authenticated using (
  user_id=(select auth.uid()) and public.is_active_member()
  and (group_id is null or public.is_app_admin() or public.is_group_member(group_id))
) with check (
  user_id=(select auth.uid()) and public.is_active_member()
  and (group_id is null or public.is_app_admin() or public.is_group_member(group_id))
);


-- Replies must point to a message in the same group.
create or replace function public.ghetto_validate_reply_group()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.reply_to_id is not null and not exists(select 1 from public.messages m where m.id=new.reply_to_id and m.group_id=new.group_id) then
    raise exception 'reply_to_id must reference a message in the same group' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.ghetto_validate_reply_group() from public,anon,authenticated;
drop trigger if exists ghetto_validate_reply_group on public.messages;
create trigger ghetto_validate_reply_group before insert or update of group_id,reply_to_id on public.messages for each row execute function public.ghetto_validate_reply_group();


-- Avoid FK failures when group/user deletion cascades fire activity triggers.
create or replace function public.ghetto_log_group_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare action_name text; target uuid; gid uuid; actor uuid; details jsonb;
begin
  actor := (select auth.uid());
  if tg_table_name='groups' then
    if tg_op='DELETE' then action_name:='group_deleted';gid:=null;details:=jsonb_build_object('name',old.name,'group_id',old.id);
    else gid:=new.id;action_name:=case when tg_op='INSERT' then 'group_created' else 'group_updated' end;details:=jsonb_build_object('name',new.name);end if;
    insert into public.activity_logs(actor_id,group_id,action,details) values(actor,gid,action_name,details);
  else
    if tg_op='DELETE' and actor is null then return old;end if;
    gid:=case when tg_op='DELETE' then old.group_id else new.group_id end;
    target:=case when tg_op='DELETE' then old.user_id else new.user_id end;
    if not exists(select 1 from public.groups g where g.id=gid) then gid:=null;end if;
    if not exists(select 1 from public.profiles p where p.id=target) then target:=null;end if;
    action_name:=case when tg_op='INSERT' then 'member_added' else 'member_removed' end;
    details:=jsonb_build_object('group_id',case when tg_op='DELETE' then old.group_id else new.group_id end);
    insert into public.activity_logs(actor_id,target_user_id,group_id,action,details) values(actor,target,gid,action_name,details);
  end if;
  if tg_op='DELETE' then return old;else return new;end if;
end;
$$;
