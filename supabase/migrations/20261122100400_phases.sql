-- The three competition phases. Standings are scoped by phase through matches.

create table public.phases (
  id uuid primary key default gen_random_uuid(),
  key public.phase_key not null,
  name text not null,
  sort_order smallint not null,
  created_at timestamptz not null default now(),
  constraint phases_key_unique unique (key),
  constraint phases_sort_order_unique unique (sort_order),
  constraint phases_name_not_blank check (length(trim(name)) > 0)
);
