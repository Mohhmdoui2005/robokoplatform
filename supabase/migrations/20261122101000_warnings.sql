-- Warnings, per team per match, optionally attached to a round.
-- issued_by is cleared if the account is deleted; the audit log keeps the history.

create table public.warnings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete restrict,
  round_id uuid references public.match_rounds (id) on delete restrict,
  team_id uuid not null references public.teams (id) on delete restrict,
  reason public.warning_reason not null,
  note text,
  issued_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
