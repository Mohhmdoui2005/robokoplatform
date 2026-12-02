-- Knockout bracket storage.
--
-- The admin places the eight quarter-finalists by hand. Slots are editable
-- until the bracket is locked. Locking creates the four quarter-final matches.
-- Later rounds are created automatically from the winners (see
-- 20261201000200_knockout_advance.sql).
--
-- Every real slot change is written to the audit log by a trigger, with the
-- actor, old value, and new value. The bracket cannot be unlocked.

------------------------------------------------------------------
-- Bracket and slots
------------------------------------------------------------------

create table public.knockout_brackets (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid not null references public.phases (id) on delete restrict,
  locked boolean not null default false,
  locked_at timestamptz,
  locked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knockout_brackets_phase_unique unique (phase_id),
  constraint knockout_brackets_lock_consistent check (
    (locked and locked_at is not null)
    or (not locked and locked_at is null)
  )
);

create table public.knockout_slots (
  id uuid primary key default gen_random_uuid(),
  bracket_id uuid not null references public.knockout_brackets (id) on delete cascade,
  slot text not null,
  team_id uuid references public.teams (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knockout_slots_slot_allowed check (
    slot in ('QF1A', 'QF1B', 'QF2A', 'QF2B', 'QF3A', 'QF3B', 'QF4A', 'QF4B')
  ),
  constraint knockout_slots_bracket_slot_unique unique (bracket_id, slot),
  -- PostgreSQL allows several NULL team_id values, so empty slots coexist
  -- while a real team can only appear once in a bracket.
  constraint knockout_slots_bracket_team_unique unique (bracket_id, team_id)
);

create index knockout_slots_bracket_idx
  on public.knockout_slots (bracket_id);

create trigger knockout_brackets_set_updated_at
  before update on public.knockout_brackets
  for each row execute function public.set_updated_at();

create trigger knockout_slots_set_updated_at
  before update on public.knockout_slots
  for each row execute function public.set_updated_at();

------------------------------------------------------------------
-- Bracket only exists in the knockout phase, and cannot be unlocked.
------------------------------------------------------------------

create or replace function public.validate_knockout_bracket()
returns trigger
language plpgsql
as $$
declare
  v_key text;
begin
  select key::text into v_key from public.phases where id = new.phase_id;

  if v_key is distinct from 'knockout' then
    raise exception 'A knockout bracket can only belong to the knockout phase.';
  end if;

  if tg_op = 'UPDATE' then
    if old.phase_id is distinct from new.phase_id then
      raise exception 'A knockout bracket cannot move to another phase.';
    end if;

    if old.locked and not new.locked then
      raise exception 'KNOCKOUT_LOCKED: A locked bracket cannot be unlocked.';
    end if;
  end if;

  return new;
end;
$$;

create trigger knockout_brackets_validate
  before insert or update on public.knockout_brackets
  for each row execute function public.validate_knockout_bracket();

create or replace function public.guard_knockout_slot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_locked boolean;
begin
  select b.locked
    into v_locked
    from public.knockout_brackets b
    where b.id = new.bracket_id;

  if v_locked is null then
    raise exception 'The slot references an unknown knockout bracket.';
  end if;

  if v_locked then
    raise exception 'KNOCKOUT_LOCKED: The bracket is locked; quarter-final slots cannot change.';
  end if;

  if tg_op = 'UPDATE' then
    if old.bracket_id is distinct from new.bracket_id then
      raise exception 'A knockout slot cannot move to another bracket.';
    end if;

    if old.slot is distinct from new.slot then
      raise exception 'A knockout slot label cannot change.';
    end if;
  end if;

  return new;
end;
$$;

create trigger knockout_slots_guard
  before insert or update on public.knockout_slots
  for each row execute function public.guard_knockout_slot();

------------------------------------------------------------------
-- Audit every slot assignment change.
------------------------------------------------------------------

create or replace function public.audit_knockout_slot_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.write_audit_entry(
      'knockout_slot',
      old.id,
      null,
      'delete',
      to_jsonb(old),
      null
    );
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- Creating the eight empty placeholders is not a slot change.
    if new.team_id is null then
      return new;
    end if;

    perform public.write_audit_entry(
      'knockout_slot',
      new.id,
      null,
      'create',
      null,
      to_jsonb(new)
    );
    return new;
  end if;

  if old.team_id is not distinct from new.team_id then
    return new;
  end if;

  perform public.write_audit_entry(
    'knockout_slot',
    new.id,
    null,
    'slot_changed',
    to_jsonb(old),
    to_jsonb(new)
  );

  return new;
end;
$$;

create trigger knockout_slots_audit
  after insert or update or delete on public.knockout_slots
  for each row execute function public.audit_knockout_slot_change();

create or replace function public.audit_knockout_bracket_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit_entry(
      'knockout_bracket',
      new.id,
      null,
      'create',
      null,
      to_jsonb(new)
    );
    return new;
  end if;

  if not old.locked and new.locked then
    perform public.write_audit_entry(
      'knockout_bracket',
      new.id,
      null,
      'bracket_locked',
      to_jsonb(old),
      to_jsonb(new)
    );
    return new;
  end if;

  perform public.write_audit_entry(
    'knockout_bracket',
    new.id,
    null,
    'update',
    to_jsonb(old),
    to_jsonb(new)
  );

  return new;
end;
$$;

create trigger knockout_brackets_audit
  after insert or update on public.knockout_brackets
  for each row execute function public.audit_knockout_bracket_change();

------------------------------------------------------------------
-- Match identity inside the bracket.
------------------------------------------------------------------

alter table public.matches
  add column bracket_match_key text;

alter table public.matches
  add constraint matches_bracket_match_key_allowed check (
    bracket_match_key is null
    or bracket_match_key in ('QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'F')
  );

alter table public.matches
  add constraint matches_bracket_match_key_unique
  unique (phase_id, bracket_match_key);

------------------------------------------------------------------
-- Admin RPCs
------------------------------------------------------------------

-- Create the one bracket for the knockout phase and its eight empty slots.
create or replace function public.admin_create_knockout_bracket()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phase_id uuid;
  v_bracket_id uuid;
  v_slot text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select id into v_phase_id from public.phases where key = 'knockout';
  if v_phase_id is null then
    raise exception 'KNOCKOUT_PHASE_NOT_FOUND: The knockout phase is missing.';
  end if;

  if exists (
    select 1 from public.knockout_brackets where phase_id = v_phase_id
  ) then
    raise exception 'KNOCKOUT_BRACKET_EXISTS: The knockout bracket already exists.';
  end if;

  insert into public.knockout_brackets (phase_id)
  values (v_phase_id)
  returning id into v_bracket_id;

  foreach v_slot in array array[
    'QF1A', 'QF1B', 'QF2A', 'QF2B', 'QF3A', 'QF3B', 'QF4A', 'QF4B'
  ]
  loop
    insert into public.knockout_slots (bracket_id, slot)
    values (v_bracket_id, v_slot);
  end loop;

  return jsonb_build_object(
    'bracket_id', v_bracket_id,
    'locked', false,
    'message', 'Knockout bracket created. Place the eight quarter-finalists.'
  );
end;
$$;

-- Set or clear one quarter-final slot. Refused after locking.
create or replace function public.admin_set_knockout_slot(
  p_slot text,
  p_team_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bracket_id uuid;
  v_locked boolean;
  v_other_slot text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  if p_slot is null or p_slot not in (
    'QF1A', 'QF1B', 'QF2A', 'QF2B', 'QF3A', 'QF3B', 'QF4A', 'QF4B'
  ) then
    raise exception 'KNOCKOUT_SLOT_INVALID: Unknown quarter-final slot.';
  end if;

  select b.id, b.locked
    into v_bracket_id, v_locked
    from public.knockout_brackets b
    join public.phases p on p.id = b.phase_id
    where p.key = 'knockout'
    limit 1;

  if v_bracket_id is null then
    raise exception 'KNOCKOUT_BRACKET_NOT_FOUND: Create the bracket first.';
  end if;

  if v_locked then
    raise exception 'KNOCKOUT_LOCKED: The bracket is locked; quarter-final slots cannot change.';
  end if;

  if p_team_id is not null then
    if not exists (select 1 from public.teams where id = p_team_id) then
      raise exception 'KNOCKOUT_TEAM_UNKNOWN: That team does not exist.';
    end if;

    select slot
      into v_other_slot
      from public.knockout_slots
      where bracket_id = v_bracket_id
        and slot <> p_slot
        and team_id = p_team_id
      limit 1;

    if v_other_slot is not null then
      raise exception 'KNOCKOUT_TEAM_DUPLICATE: That team already occupies slot %.', v_other_slot;
    end if;
  end if;

  update public.knockout_slots
  set team_id = p_team_id
  where bracket_id = v_bracket_id and slot = p_slot;

  if not found then
    raise exception 'KNOCKOUT_SLOT_INVALID: The bracket has no slot %.', p_slot;
  end if;

  return jsonb_build_object(
    'slot', p_slot,
    'team_id', p_team_id,
    'message', 'Slot saved. The change is recorded in the audit log.'
  );
end;
$$;

-- Lock the bracket and create the four quarter-final matches.
create or replace function public.admin_lock_knockout_bracket()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bracket_id uuid;
  v_phase_id uuid;
  v_locked boolean;
  v_filled integer;
  v_distinct integer;
  v_index integer;
  v_team_a uuid;
  v_team_b uuid;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select b.id, b.phase_id, b.locked
    into v_bracket_id, v_phase_id, v_locked
    from public.knockout_brackets b
    join public.phases p on p.id = b.phase_id
    where p.key = 'knockout'
    limit 1;

  if v_bracket_id is null then
    raise exception 'KNOCKOUT_BRACKET_NOT_FOUND: Create the bracket first.';
  end if;

  if v_locked then
    raise exception 'KNOCKOUT_LOCKED: The bracket is already locked.';
  end if;

  select
    count(*) filter (where team_id is not null),
    count(distinct team_id)
    into v_filled, v_distinct
    from public.knockout_slots
    where bracket_id = v_bracket_id;

  if v_filled <> 8 or v_distinct <> 8 then
    raise exception 'KNOCKOUT_INCOMPLETE: Place 8 distinct teams in the eight quarter-final slots before locking.';
  end if;

  update public.knockout_brackets
  set locked = true,
      locked_at = now(),
      locked_by = auth.uid()
  where id = v_bracket_id;

  for v_index in 1..4 loop
    select team_id into v_team_a
      from public.knockout_slots
      where bracket_id = v_bracket_id and slot = 'QF' || v_index || 'A';

    select team_id into v_team_b
      from public.knockout_slots
      where bracket_id = v_bracket_id and slot = 'QF' || v_index || 'B';

    insert into public.matches (
      phase_id,
      stage,
      team_a_id,
      team_b_id,
      match_order,
      status,
      match_type,
      round_format,
      bracket_match_key
    ) values (
      v_phase_id,
      'Quarter-final',
      v_team_a,
      v_team_b,
      v_index - 1,
      'scheduled',
      'normal',
      3,
      'QF' || v_index
    );
  end loop;

  return jsonb_build_object(
    'locked', true,
    'matches_created', 4,
    'message', 'Knockout bracket locked. Quarter-final matches created.'
  );
end;
$$;

------------------------------------------------------------------
-- Access
------------------------------------------------------------------

alter table public.knockout_brackets enable row level security;
alter table public.knockout_slots enable row level security;

create policy screen_read on public.knockout_brackets
  for select to anon using (true);

create policy screen_read on public.knockout_slots
  for select to anon using (true);

create policy competition_read on public.knockout_brackets
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.knockout_slots
  for select to authenticated using (public.app_role() is not null);

create policy admin_all on public.knockout_brackets
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.knockout_slots
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select on public.knockout_brackets, public.knockout_slots
  to anon, authenticated;

grant select, insert, update, delete
  on public.knockout_brackets, public.knockout_slots
  to authenticated;

revoke all on function public.admin_create_knockout_bracket() from public, anon;
grant execute on function public.admin_create_knockout_bracket() to authenticated;

revoke all on function public.admin_set_knockout_slot(text, uuid) from public, anon;
grant execute on function public.admin_set_knockout_slot(text, uuid) to authenticated;

revoke all on function public.admin_lock_knockout_bracket() from public, anon;
grant execute on function public.admin_lock_knockout_bracket() to authenticated;
