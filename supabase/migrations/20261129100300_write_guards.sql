-- Column-level guards. RLS decides who may update a row; these triggers decide
-- which columns that role may change.

-- Organizers may only change a match's status. Everything that affects the
-- result or the pairing stays with the admin.
create or replace function public.guard_match_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.app_role();
begin
  if v_role = 'admin' then
    return new;
  end if;

  if v_role is distinct from 'organizer' then
    raise exception 'Only admins and organizers may update matches.';
  end if;

  if new.id is distinct from old.id
     or new.phase_id is distinct from old.phase_id
     or new.stage is distinct from old.stage
     or new.group_id is distinct from old.group_id
     or new.arena_id is distinct from old.arena_id
     or new.team_a_id is distinct from old.team_a_id
     or new.team_b_id is distinct from old.team_b_id
     or new.match_order is distinct from old.match_order
     or new.match_type is distinct from old.match_type
     or new.round_format is distinct from old.round_format
     or new.special_outcome is distinct from old.special_outcome
     or new.special_outcome_team_id is distinct from old.special_outcome_team_id
     or new.awarded_points_a is distinct from old.awarded_points_a
     or new.awarded_points_b is distinct from old.awarded_points_b
     or new.created_at is distinct from old.created_at
  then
    raise exception 'Organizers may only change the match status.';
  end if;

  return new;
end;
$$;

create trigger matches_guard_update
  before update on public.matches
  for each row execute function public.guard_match_update();

-- Organizers may only move a team through check-in and inspection statuses.
-- Name, level, withdrawal, and disqualification stay with the admin.
create or replace function public.guard_team_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.app_role();
begin
  if v_role = 'admin' then
    return new;
  end if;

  if v_role is distinct from 'organizer' then
    raise exception 'Only admins and organizers may update teams.';
  end if;

  if new.id is distinct from old.id
     or new.name is distinct from old.name
     or new.level is distinct from old.level
     or new.created_at is distinct from old.created_at
  then
    raise exception 'Organizers may only change the team status.';
  end if;

  if new.status not in ('present', 'inspected', 'failed_inspection', 'absent') then
    raise exception 'Organizers may only set check-in and inspection statuses.';
  end if;

  return new;
end;
$$;

create trigger teams_guard_update
  before update on public.teams
  for each row execute function public.guard_team_update();
