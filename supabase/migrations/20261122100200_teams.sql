-- Teams. Level stays null until Phase 1 ends; labels (Shogun, Samurai,
-- Ashigaru) are derived from the number by the app, never stored.
-- Deletion is restricted by the match foreign keys: a team that has played
-- cannot be hard-deleted, only marked withdrawn.

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status public.team_status not null default 'registered',
  level smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teams_name_unique unique (name),
  constraint teams_name_not_blank check (length(trim(name)) > 0),
  constraint teams_level_range check (level is null or level between 1 and 3)
);
