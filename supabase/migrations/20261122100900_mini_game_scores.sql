-- Jury-entered final mini-game totals. One row per team per match.
-- Negative scores are allowed. No scoring rules are encoded.

create table public.mini_game_scores (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete restrict,
  team_id uuid not null references public.teams (id) on delete restrict,
  points integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mini_game_scores_match_team_unique unique (match_id, team_id)
);
