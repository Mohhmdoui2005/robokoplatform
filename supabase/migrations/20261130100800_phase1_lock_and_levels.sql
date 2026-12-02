-- Lock Phase 1 and assign levels to the top 15 teams.
--
-- The app derives the standings from raw rounds, mini-game scores, warnings, and
-- special outcomes (src/lib/standings.ts) and sends the computed PhaseStandings
-- JSON. This function is the privileged write path: it validates the payload,
-- refuses to lock while an unresolved tie straddles the top-15 cutoff, and then
-- assigns level 1 (ranks 1-5), level 2 (6-10), and level 3 (11-15).
--
-- Locking is refused once a group draw exists, because the draw depends on the
-- levels. Before the draw it may be re-run to correct a mistaken lock.

drop function if exists public.admin_lock_phase1();

create or replace function public.admin_lock_phase1_with_standings(p_standings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_teams integer;
  v_required integer;
  v_qualified integer;
  v_distinct_teams integer;
  v_rank integer;
  v_level smallint;
  v_team_id uuid;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  if not exists (select 1 from public.phases where key = 'phase_1') then
    raise exception 'PHASE1_NOT_FOUND: Phase 1 is missing.';
  end if;

  if jsonb_typeof(p_standings) is distinct from 'object'
     or jsonb_typeof(p_standings -> 'standings') is distinct from 'array' then
    raise exception 'STANDINGS_INVALID: The standings payload is missing.';
  end if;

  if coalesce((p_standings -> 'cutoff' ->> 'unresolvedTie')::boolean, false) then
    raise exception 'PHASE1_CUTOFF_TIED: An unresolved tie touches the top-15 cutoff. Resolve it with a playoff before locking.';
  end if;

  if exists (select 1 from public.group_members) then
    raise exception 'GROUP_DRAW_EXISTS: The group draw already uses these levels. Clear the draw before re-locking Phase 1.';
  end if;

  select count(*) into v_total_teams from public.teams;
  v_required := least(15, v_total_teams);

  if v_required = 0 then
    raise exception 'STANDINGS_INVALID: There are no teams to rank.';
  end if;

  select
    count(*),
    count(distinct (elem ->> 'teamId')::uuid)
  into v_qualified, v_distinct_teams
  from jsonb_array_elements(p_standings -> 'standings') as elem
  where coalesce((elem ->> 'qualifies')::boolean, false);

  if v_qualified <> v_required then
    raise exception 'STANDINGS_INVALID: Expected % qualified teams, found %.', v_required, v_qualified;
  end if;

  if v_distinct_teams <> v_required then
    raise exception 'STANDINGS_INVALID: Qualified teams must be unique.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_standings -> 'standings') as elem
    where coalesce((elem ->> 'qualifies')::boolean, false)
      and (
        (elem ->> 'rank') is null
        or (elem ->> 'rank')::integer < 1
        or (elem ->> 'rank')::integer > v_required
      )
  ) then
    raise exception 'STANDINGS_INVALID: Qualified ranks must be between 1 and %.', v_required;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_standings -> 'standings') as elem
    where coalesce((elem ->> 'qualifies')::boolean, false)
      and not exists (
        select 1
        from public.teams t
        where t.id = (elem ->> 'teamId')::uuid
      )
  ) then
    raise exception 'STANDINGS_INVALID: The standings reference an unknown team.';
  end if;

  -- Clear any previous lock before applying the new one.
  update public.teams set level = null where level is not null;

  for v_rank in 1..v_required loop
    select q.team_id
      into v_team_id
      from (
        select
          (elem ->> 'teamId')::uuid as team_id,
          (elem ->> 'rank')::integer as rank_position,
          ordinality
        from jsonb_array_elements(p_standings -> 'standings')
          with ordinality as entry(elem, ordinality)
        where coalesce((elem ->> 'qualifies')::boolean, false)
      ) q
      order by q.rank_position asc, q.ordinality asc
      offset v_rank - 1
      limit 1;

    if v_team_id is null then
      raise exception 'STANDINGS_INVALID: No qualified team at position %.', v_rank;
    end if;

    v_level := case
      when v_rank <= 5 then 1
      when v_rank <= 10 then 2
      else 3
    end;

    update public.teams set level = v_level where id = v_team_id;

    v_team_id := null;
  end loop;

  return jsonb_build_object(
    'locked', true,
    'levels_assigned', v_required,
    'message', 'Phase 1 locked. Levels assigned to the top ' || v_required || ' teams.'
  );
end;
$$;

revoke all on function public.admin_lock_phase1_with_standings(jsonb) from public, anon;
grant execute on function public.admin_lock_phase1_with_standings(jsonb) to authenticated;
