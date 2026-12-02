-- Indexes for the read paths used by the public screen, jury, and standings.
-- Rounds by match are already indexed by the unique (match_id, round_number)
-- constraint, and mini-game rows by unique (match_id, team_id).

create index matches_arena_status_order_idx
  on public.matches (arena_id, status, match_order);

create index matches_phase_idx
  on public.matches (phase_id);

create index matches_team_a_idx
  on public.matches (team_a_id);

create index matches_team_b_idx
  on public.matches (team_b_id);

create index matches_group_idx
  on public.matches (group_id)
  where group_id is not null;

create index warnings_match_idx
  on public.warnings (match_id);

create index warnings_round_idx
  on public.warnings (round_id)
  where round_id is not null;

create index audit_log_entity_idx
  on public.audit_log (entity_type, entity_id, created_at desc);

create index audit_log_match_idx
  on public.audit_log (match_id, created_at desc);
