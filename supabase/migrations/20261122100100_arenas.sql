-- The six dohyos. Exactly six rows are seeded in the reference-data migration.

create table public.arenas (
  id uuid primary key default gen_random_uuid(),
  number smallint not null,
  name text not null,
  created_at timestamptz not null default now(),
  constraint arenas_number_unique unique (number),
  constraint arenas_name_unique unique (name),
  constraint arenas_number_range check (number between 1 and 6),
  constraint arenas_name_not_blank check (length(trim(name)) > 0)
);
