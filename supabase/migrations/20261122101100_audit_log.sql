-- Append-only audit trail for rounds, mini-game scores, warnings, and special
-- outcomes. actor_label survives account deletion so "who" is never lost.

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_label text not null,
  action public.audit_action not null,
  entity_type public.audit_entity not null,
  entity_id uuid not null,
  match_id uuid references public.matches (id) on delete set null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);
