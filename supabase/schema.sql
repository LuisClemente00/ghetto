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
  created_at timestamptz not null default now()
);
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

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.messages enable row level security;

revoke all on public.profiles, public.invites, public.messages from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, status) on public.profiles to authenticated;
grant select, insert on public.messages to authenticated;

drop policy if exists "members read profiles" on public.profiles;
create policy "active members read profiles" on public.profiles for select to authenticated using (is_active = true);
drop policy if exists "members update own display name" on public.profiles;
create policy "active members update own display name" on public.profiles for update to authenticated using (id = (select auth.uid()) and is_active = true) with check (id = (select auth.uid()) and is_active = true);

drop policy if exists "members read messages" on public.messages;
create policy "active members read messages" on public.messages for select to authenticated using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));
drop policy if exists "members send as self" on public.messages;
create policy "active members send as self" on public.messages for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

-- Invitation rows are unavailable to browser clients; Netlify Functions use the service role.
revoke all on public.invites from anon, authenticated;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
