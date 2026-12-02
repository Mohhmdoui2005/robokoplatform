-- Matches. No winner, match points, or standings columns exist by design:
-- everything is derived from rounds, mini-game totals, warnings, and the
-- special outcome.
--
-- round_format is format metadata (3, or 5 for the final), used to validate
-- round numbers. It is not a result.

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid not null references public.phases (id) on delete restrict,
  stage text not null,
  group_id uuid,
  arena_id uuid references public.arenas (id) on delete restrict,
  team_a_id uuid not null references public.teams (id) on delete restrict,
  team_b_id uuid not null references public.teams (id) on delete restrict,
  match_order integer not null default 0,
  status public.match_status not null default 'scheduled',
  match_type public.match_type not null default 'normal',
  round_format smallint not null default 3,
  special_outcome public.special_outcome,
  special_outcome_team_id uuid references public.teams (id) on delete restrict,
  awarded_points_a smallint,
  awarded_points_b smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint matches_stage_not_blank check (length(trim(stage)) > 0),
  constraint matches_teams_differ check (team_a_id <> team_b_id),
  constraint matches_match_order_non_negative check (match_order >= 0),
  constraint matches_round_format_allowed check (round_format in (3, 5)),
  constraint matches_final_round_format check (
    round_format = 3 or lower(trim(stage)) = 'final'
  ),
  constraint matches_group_fk foreign key (phase_id, group_id)
    references public.groups (phase_id, id) on delete restrict,
  constraint matches_special_outcome_parts check (
    special_outcome is null
    or (
      special_outcome = 'both_lose'
      and special_outcome_team_id is null
    )
    or (
      special_outcome in ('no_show', 'disqualification')
      and special_outcome_team_id is not null
      and special_outcome_team_id in (team_a_id, team_b_id)
    )
  ),
  constraint matches_awarded_points check (
    (
      special_outcome = 'disqualification'
      and awarded_points_a is not null
      and awarded_points_b is not null
    )
    or (
      special_outcome is distinct from 'disqualification'
      and awarded_points_a is null
      and awarded_points_b is null
    )
  )
);
