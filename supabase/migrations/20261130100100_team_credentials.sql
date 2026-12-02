-- Team logins. The Supabase Auth user lives in auth.users; this table keeps the
-- badge code and PIN that the admin prints, plus the auth user id so the admin
-- service can reset a PIN or delete the login.
--
-- PINs are stored so the admin can reprint or export them, as requested. Only
-- admins can read this table; it is never exposed to the public screen or to
-- participants.
--
-- login_code is the local part of the synthetic auth email:
--   <login_code>@badge.roboko.invalid

create table public.team_credentials (
  team_id uuid primary key references public.teams (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  login_code text not null,
  pin text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_credentials_code_lower check (login_code = lower(login_code)),
  constraint team_credentials_code_format check (
    login_code ~ '^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$'
  ),
  constraint team_credentials_pin_format check (pin ~ '^[0-9]{6}$')
);

create unique index team_credentials_code_unique
  on public.team_credentials (login_code);

create trigger team_credentials_set_updated_at
  before update on public.team_credentials
  for each row execute function public.set_updated_at();

-- Team names must also be unique ignoring case, so "Shogun" and "shogun" cannot
-- become two logins that look the same on a badge.
create unique index teams_name_lower_unique
  on public.teams (lower(name));

alter table public.team_credentials enable row level security;

create policy admin_all on public.team_credentials
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.team_credentials
  to authenticated;

-- Admins already insert and update profiles; deleting a profile is needed when
-- a team with no matches is removed.
create policy admin_delete on public.profiles
  for delete to authenticated
  using (public.is_admin());

grant delete on public.profiles to authenticated;
