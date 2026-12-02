-- Group phase draw and match creation.
-- The draw randomly places one team of each level (1=Shogun, 2=Samurai, 3=Ashigaru)
-- into each of groups A–E. The admin can preview, redo, and lock the draw.
-- Once locked, 15 group matches are created (round-robin within each group of 3).

-- Preview a draw without saving it.
create or replace function public.admin_preview_group_draw()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_level1 uuid[];
  v_level2 uuid[];
  v_level3 uuid[];
  v_groups jsonb := '[]'::jsonb;
  v_group jsonb;
  v_idx integer;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  -- Verify Phase 1 is locked (levels assigned)
  if not exists (
    select 1 from public.teams
    where level is not null
  ) then
    raise exception 'Phase 1 not locked. Levels have not been assigned.';
  end if;

  -- Verify exactly 15 teams have levels 1, 2, or 3
  if (select count(*) from public.teams where level in (1, 2, 3)) <> 15 then
    raise exception 'Exactly 15 teams must have levels assigned (5 per level).';
  end if;

  if (select count(*) from public.teams where level = 1) <> 5 then
    raise exception 'Expected 5 level-1 teams.';
  end if;
  if (select count(*) from public.teams where level = 2) <> 5 then
    raise exception 'Expected 5 level-2 teams.';
  end if;
  if (select count(*) from public.teams where level = 3) <> 5 then
    raise exception 'Expected 5 level-3 teams.';
  end if;

  -- Check for existing group members (draw already done/locked)
  if exists (select 1 from public.group_members) then
    raise exception 'GROUP_DRAW_EXISTS: A group draw already exists. Use the locked draw or clear it first.';
  end if;

  -- Fetch teams by level, ordered randomly
  select array_agg(id order by random()) into v_level1
    from public.teams where level = 1;
  select array_agg(id order by random()) into v_level2
    from public.teams where level = 2;
  select array_agg(id order by random()) into v_level3
    from public.teams where level = 3;

  -- Build 5 groups A-E, one team from each level
  for v_idx in 1..5 loop
    v_group := jsonb_build_object(
      'label', chr(64 + v_idx), -- A=65
      'level1TeamId', v_level1[v_idx],
      'level2TeamId', v_level2[v_idx],
      'level3TeamId', v_level3[v_idx]
    );
    v_groups := v_groups || v_group;
  end loop;

  return jsonb_build_object(
    'groups', v_groups,
    'preview', true,
    'message', 'Draw preview generated. Call admin_lock_group_draw to save it.'
  );
end;
$$;

-- Lock the group draw: create groups and group_members rows.
-- The admin must pass the exact group composition from a preview.
create or replace function public.admin_lock_group_draw(p_groups jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_phase_id uuid;
  v_group_id uuid;
  v_group record;
  v_members jsonb := '[]'::jsonb;
  v_draw_audit jsonb;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select id into v_group_phase_id from public.phases where key = 'group';
  if v_group_phase_id is null then
    raise exception 'Group phase not found.';
  end if;

  if p_groups is null then
    raise exception 'No group composition provided.';
  end if;

  -- Validate the input structure: 5 groups A-E, each with level1/2/3TeamId
  if jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) <> 5 then
    raise exception 'Expected exactly 5 groups.';
  end if;

  -- Verify all 15 team IDs are present exactly once across levels
  with team_ids as (
    select jsonb_array_elements(p_groups) as grp
  ),
  flattened as (
    select
      (grp->>'label') as label,
      (grp->>'level1TeamId')::uuid as l1,
      (grp->>'level2TeamId')::uuid as l2,
      (grp->>'level3TeamId')::uuid as l3
    from team_ids
  )
  select
    jsonb_agg(jsonb_build_object('team_id', l1, 'level', 1)) ||
    jsonb_agg(jsonb_build_object('team_id', l2, 'level', 2)) ||
    jsonb_agg(jsonb_build_object('team_id', l3, 'level', 3))
    into v_members
  from flattened;

  if (select count(*) from jsonb_array_elements(v_members)) <> 15 then
    raise exception 'Expected 15 team entries.';
  end if;

  if exists (
    select 1 from (
      select (elem->>'team_id')::uuid as tid from jsonb_array_elements(v_members) as elem
    ) t
    group by tid having count(*) > 1
  ) then
    raise exception 'Duplicate team in group draw.';
  end if;

  -- Verify each team has the correct level
  if exists (
    select 1 from (
      select (elem->>'team_id')::uuid as tid, (elem->>'level')::int as lvl from jsonb_array_elements(v_members) as elem
    ) m
    join public.teams t on t.id = m.tid
    where t.level is distinct from m.lvl
  ) then
    raise exception 'Team level mismatch in draw.';
  end if;

  -- Verify labels A-E, each used exactly once
  if exists (
    select 1 from jsonb_array_elements(p_groups) as grp
    where grp->>'label' not in ('A','B','C','D','E')
  ) then
    raise exception 'Group labels must be A, B, C, D, E.';
  end if;

  if (
    select count(distinct grp->>'label')
    from jsonb_array_elements(p_groups) as grp
  ) <> 5 then
    raise exception 'Each group label A-E must appear exactly once.';
  end if;

  -- Verify every team referenced exists (the join above would otherwise drop it)
  if (
    select count(*)
    from (
      select (elem->>'team_id')::uuid as tid
      from jsonb_array_elements(v_members) as elem
    ) m
    join public.teams t on t.id = m.tid
  ) <> 15 then
    raise exception 'The draw references a team that does not exist.';
  end if;

  -- Create groups and members in a transaction (function is atomic)
  for v_group in
    select
      (elem->>'label')::text as label,
      (elem->>'level1TeamId')::uuid as l1,
      (elem->>'level2TeamId')::uuid as l2,
      (elem->>'level3TeamId')::uuid as l3
    from jsonb_array_elements(p_groups) as elem
  loop
    insert into public.groups (phase_id, label)
    values (v_group_phase_id, v_group.label)
    returning id into v_group_id;

    insert into public.group_members (group_id, team_id)
    values (v_group_id, v_group.l1), (v_group_id, v_group.l2), (v_group_id, v_group.l3);
  end loop;

  -- Build audit payload
  v_draw_audit := jsonb_build_object(
    'action', 'group_draw_locked',
    'groups', p_groups
  );

  perform public.write_audit_entry(
    'group_draw',
    gen_random_uuid(), -- synthetic entity_id for the draw event
    null,
    'group_draw_locked',
    null,
    v_draw_audit
  );

  return jsonb_build_object(
    'locked', true,
    'message', 'Group draw locked. 5 groups created with 3 teams each.'
  );
end;
$$;

-- Create the 15 group matches (round-robin within each group of 3).
-- Each group of 3 teams produces 3 matches: A vs B, B vs C, A vs C.
-- Matches are created with status=scheduled, round_format=3, match_type=normal.
-- The admin will later set arena_id and match_order per match.
create or replace function public.admin_create_group_matches()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_phase_id uuid;
  v_group record;
  v_match_count integer := 0;
  v_team_ids uuid[];
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select id into v_group_phase_id from public.phases where key = 'group';
  if v_group_phase_id is null then
    raise exception 'Group phase not found.';
  end if;

  if not exists (select 1 from public.groups where phase_id = v_group_phase_id) then
    raise exception 'No groups exist. Lock the group draw first.';
  end if;

  if exists (
    select 1 from public.matches
    where phase_id = v_group_phase_id and match_type = 'normal'
  ) then
    raise exception 'GROUP_MATCHES_EXIST: Group matches already created.';
  end if;

  for v_group in
    select g.id as group_id
    from public.groups g
    where g.phase_id = v_group_phase_id
    order by g.label
  loop
    select array_agg(gm.team_id order by gm.team_id) into v_team_ids
    from public.group_members gm
    where gm.group_id = v_group.group_id;

    if array_length(v_team_ids, 1) <> 3 then
      raise exception 'Group % does not have exactly 3 teams.', v_group.group_id;
    end if;

    -- 3 matches per group: (0,1), (1,2), (0,2)
    insert into public.matches (
      phase_id, stage, group_id, team_a_id, team_b_id,
      match_order, match_type, round_format, status
    ) values
      (v_group_phase_id, 'Group', v_group.group_id, v_team_ids[1], v_team_ids[2], 0, 'normal', 3, 'scheduled'),
      (v_group_phase_id, 'Group', v_group.group_id, v_team_ids[2], v_team_ids[3], 0, 'normal', 3, 'scheduled'),
      (v_group_phase_id, 'Group', v_group.group_id, v_team_ids[1], v_team_ids[3], 0, 'normal', 3, 'scheduled');
    
    v_match_count := v_match_count + 3;
  end loop;

  return jsonb_build_object(
    'matches_created', v_match_count,
    'message', v_match_count || ' group matches created. Set arena and order for each match.'
  );
end;
$$;

-- Clear the group draw (only if no matches have results yet).
create or replace function public.admin_clear_group_draw()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_phase_id uuid;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select id into v_group_phase_id from public.phases where key = 'group';
  if v_group_phase_id is null then
    raise exception 'Group phase not found.';
  end if;

  -- Refuse if any group match has results (rounds, scores, warnings, or a
  -- derived result such as a finished/special-outcome match).
  if exists (
    select 1 from public.matches m
    where m.phase_id = v_group_phase_id
      and m.match_type = 'normal'
      and (
        m.status = 'finished'
        or m.special_outcome is not null
        or exists (select 1 from public.match_rounds r where r.match_id = m.id)
        or exists (select 1 from public.mini_game_scores s where s.match_id = m.id)
        or exists (select 1 from public.warnings w where w.match_id = m.id)
      )
  ) then
    raise exception 'GROUP_RESULTS_EXIST: Cannot clear draw after results are recorded.';
  end if;

  -- Delete in order: matches, group_members, groups
  delete from public.matches
  where phase_id = v_group_phase_id and match_type = 'normal';

  delete from public.group_members
  where group_id in (select id from public.groups where phase_id = v_group_phase_id);

  delete from public.groups where phase_id = v_group_phase_id;

  perform public.write_audit_entry(
    'group_draw',
    gen_random_uuid(),
    null,
    'group_draw_cleared',
    null,
    jsonb_build_object('action', 'group_draw_cleared')
  );

  return jsonb_build_object(
    'cleared', true,
    'message', 'Group draw and matches cleared.'
  );
end;
$$;

revoke all on function public.admin_preview_group_draw() from public, anon;
grant execute on function public.admin_preview_group_draw() to authenticated;

revoke all on function public.admin_lock_group_draw(jsonb) from public, anon;
grant execute on function public.admin_lock_group_draw(jsonb) to authenticated;

revoke all on function public.admin_create_group_matches() from public, anon;
grant execute on function public.admin_create_group_matches() to authenticated;

revoke all on function public.admin_clear_group_draw() from public, anon;
grant execute on function public.admin_clear_group_draw() to authenticated;