-- One profile per auth user, with the competition role.
-- Participants belong to exactly one team (one login per team).
-- Jury members belong to exactly one dohyo. Admin and organizer have no links.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.profile_role not null,
  display_name text not null,
  team_id uuid references public.teams (id) on delete restrict,
  arena_id uuid references public.arenas (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_not_blank check (length(trim(display_name)) > 0),
  constraint profiles_role_links check (
    (role = 'participant' and team_id is not null and arena_id is null)
    or (role = 'jury' and arena_id is not null and team_id is null)
    or (role in ('admin', 'organizer') and team_id is null and arena_id is null)
  )
);

create unique index profiles_one_participant_per_team
  on public.profiles (team_id)
  where role = 'participant';
