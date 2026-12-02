-- Raw round outcomes, including sudden-death extra rounds.
-- reason is optional and only allowed on a draw.

create table public.match_rounds (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete restrict,
  round_number smallint not null,
  is_sudden_death boolean not null default false,
  outcome public.round_outcome not null,
  reason public.round_reason,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint match_rounds_round_number_positive check (round_number > 0),
  constraint match_rounds_match_round_unique unique (match_id, round_number),
  constraint match_rounds_reason_only_on_draw check (
    reason is null or outcome = 'draw'
  )
);
