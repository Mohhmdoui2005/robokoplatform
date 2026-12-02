-- Groups A–E. (phase_id, id) is unique so matches can use a composite foreign
-- key that guarantees a match's group belongs to the match's phase.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid not null references public.phases (id) on delete restrict,
  label text not null,
  created_at timestamptz not null default now(),
  constraint groups_label_allowed check (label in ('A', 'B', 'C', 'D', 'E')),
  constraint groups_phase_label_unique unique (phase_id, label),
  constraint groups_phase_id_unique unique (phase_id, id)
);
