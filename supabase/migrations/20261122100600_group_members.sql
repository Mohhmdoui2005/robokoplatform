-- Group membership: one row per team in a group. A team can belong to only one
-- group. A deferred constraint trigger (integrity migration) checks that every
-- group ends with exactly 3 teams, one per level.

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (group_id, team_id),
  constraint group_members_team_unique unique (team_id)
);
