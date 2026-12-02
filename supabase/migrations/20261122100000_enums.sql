-- Roboko 2026 — enum types used by the competition schema.

create type public.team_status as enum (
  'registered',
  'present',
  'inspected',
  'failed_inspection',
  'absent',
  'withdrawn',
  'disqualified'
);

create type public.profile_role as enum (
  'admin',
  'organizer',
  'jury',
  'participant'
);

create type public.phase_key as enum (
  'phase_1',
  'group',
  'knockout'
);

create type public.match_status as enum (
  'scheduled',
  'called',
  'in_progress',
  'finished'
);

create type public.match_type as enum (
  'normal',
  'playoff'
);

create type public.special_outcome as enum (
  'no_show',
  'both_lose',
  'disqualification'
);

create type public.round_outcome as enum (
  'win_a',
  'win_b',
  'draw'
);

create type public.round_reason as enum (
  'push_out',
  'forfeit',
  'malfunction',
  'timeout',
  'mutual_agreement',
  'no_movement'
);

create type public.warning_reason as enum (
  'damaged_dohyo',
  'preparation_over_one_minute',
  'early_start',
  'other'
);

create type public.audit_action as enum (
  'create',
  'update'
);

create type public.audit_entity as enum (
  'round',
  'mini_game_score',
  'warning',
  'special_outcome'
);
