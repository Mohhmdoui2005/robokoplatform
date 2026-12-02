-- Competition-integrity triggers. These enforce the rules that cannot be
-- expressed as simple column checks.

-- A match belongs to a group only in the group phase, and the five-round
-- format is only allowed in the knockout final.
create or replace function public.validate_match_phase_group()
returns trigger
language plpgsql
as $$
declare
  v_key text;
begin
  select key::text into v_key from public.phases where id = new.phase_id;

  if v_key is null then
    raise exception 'Match references an unknown phase.';
  end if;

  if v_key = 'group' then
    if new.group_id is null then
      raise exception 'A group-phase match must reference a group.';
    end if;
  elsif new.group_id is not null then
    raise exception 'Only group-phase matches may reference a group.';
  end if;

  if new.round_format = 5 and v_key <> 'knockout' then
    raise exception 'The five-round format is only allowed in the knockout.';
  end if;

  return new;
end;
$$;

create trigger matches_validate_phase_group
  before insert or update on public.matches
  for each row execute function public.validate_match_phase_group();

-- Both-lose is a valid outcome in Phase 1 and groups, never in the knockout.
create or replace function public.validate_special_outcome()
returns trigger
language plpgsql
as $$
declare
  v_key text;
begin
  if new.special_outcome = 'both_lose' then
    select key::text into v_key from public.phases where id = new.phase_id;

    if v_key = 'knockout' then
      raise exception 'Both-lose is not allowed in a knockout match.';
    end if;
  end if;

  return new;
end;
$$;

create trigger matches_validate_special_outcome
  before insert or update on public.matches
  for each row execute function public.validate_special_outcome();

-- Round numbers must fit the match format. Sudden-death rounds are the only
-- exception, must come after all regular rounds, must be numbered
-- consecutively, and cannot follow an already decisive sudden-death round.
create or replace function public.validate_match_round()
returns trigger
language plpgsql
as $$
declare
  v_format smallint;
  v_phase text;
  v_regular_count integer;
  v_existing_sd integer;
  v_decided boolean;
begin
  select m.round_format, p.key::text
    into v_format, v_phase
    from public.matches m
    join public.phases p on p.id = m.phase_id
    where m.id = new.match_id;

  if v_format is null then
    raise exception 'Round references an unknown match.';
  end if;

  if new.is_sudden_death then
    if v_phase <> 'knockout' then
      raise exception 'Sudden-death rounds are only allowed in knockout matches.';
    end if;

    if new.round_number <= v_format then
      raise exception 'Sudden-death round numbers must be greater than the %-round format.', v_format;
    end if;

    select count(*)
      into v_regular_count
      from public.match_rounds
      where match_id = new.match_id
        and not is_sudden_death;

    if v_regular_count < v_format then
      raise exception 'All % regular rounds must be recorded before sudden death starts.', v_format;
    end if;

    select count(*)
      into v_existing_sd
      from public.match_rounds
      where match_id = new.match_id
        and is_sudden_death
        and id <> new.id;

    if new.round_number <> v_format + v_existing_sd + 1 then
      raise exception 'Sudden-death rounds must be numbered consecutively after the regular rounds.';
    end if;

    select exists (
      select 1
      from public.match_rounds
      where match_id = new.match_id
        and is_sudden_death
        and outcome <> 'draw'
        and id <> new.id
    )
    into v_decided;

    if v_decided then
      raise exception 'This match already has a decisive sudden-death round.';
    end if;
  else
    if new.round_number > v_format then
      raise exception 'Round % exceeds the %-round format for this match.', new.round_number, v_format;
    end if;

    if tg_op = 'INSERT' and exists (
      select 1
      from public.match_rounds
      where match_id = new.match_id
        and is_sudden_death
    ) then
      raise exception 'Regular rounds cannot be added after sudden death has started.';
    end if;
  end if;

  return new;
end;
$$;

create trigger match_rounds_validate
  before insert or update on public.match_rounds
  for each row execute function public.validate_match_round();

-- A mini-game score must belong to one of the two teams in the match.
create or replace function public.validate_mini_game_team()
returns trigger
language plpgsql
as $$
declare
  v_a uuid;
  v_b uuid;
begin
  select team_a_id, team_b_id
    into v_a, v_b
    from public.matches
    where id = new.match_id;

  if v_a is null then
    raise exception 'Mini-game score references an unknown match.';
  end if;

  if new.team_id not in (v_a, v_b) then
    raise exception 'Mini-game scores must belong to one of the two match teams.';
  end if;

  return new;
end;
$$;

create trigger mini_game_scores_validate_team
  before insert or update on public.mini_game_scores
  for each row execute function public.validate_mini_game_team();

-- Warnings must reference a team in the match and a round of that match, and
-- must be issued by a jury or admin profile.
create or replace function public.validate_warning()
returns trigger
language plpgsql
as $$
declare
  v_a uuid;
  v_b uuid;
  v_round_match uuid;
  v_role text;
begin
  select team_a_id, team_b_id
    into v_a, v_b
    from public.matches
    where id = new.match_id;

  if v_a is null then
    raise exception 'Warning references an unknown match.';
  end if;

  if new.team_id not in (v_a, v_b) then
    raise exception 'Warnings must belong to one of the two match teams.';
  end if;

  if new.round_id is not null then
    select match_id
      into v_round_match
      from public.match_rounds
      where id = new.round_id;

    if v_round_match is distinct from new.match_id then
      raise exception 'The warning round must belong to the same match.';
    end if;
  end if;

  if new.issued_by is not null then
    select role::text into v_role from public.profiles where id = new.issued_by;

    if v_role is null then
      raise exception 'Warning references an unknown issuer.';
    end if;

    if v_role not in ('jury', 'admin') then
      raise exception 'Warnings must be issued by a jury or admin account.';
    end if;
  elsif tg_op = 'INSERT' then
    raise exception 'Warnings must record who issued them.';
  end if;

  return new;
end;
$$;

create trigger warnings_validate
  before insert or update on public.warnings
  for each row execute function public.validate_warning();

-- A knockout or playoff match cannot move to "finished" without a winner.
-- Winner: more round wins, then mini-game totals. Sudden death decides a tied
-- knockout through its decisive round. A tied playoff is rejected until the
-- playoff tie mechanism is decided.
create or replace function public.ensure_match_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phase text;
  v_wins_a bigint;
  v_wins_b bigint;
  v_mg_a bigint;
  v_mg_b bigint;
begin
  if new.status <> 'finished' or old.status = 'finished' then
    return new;
  end if;

  select key::text into v_phase from public.phases where id = new.phase_id;

  if v_phase <> 'knockout' and new.match_type <> 'playoff' then
    return new;
  end if;

  if new.special_outcome = 'no_show' then
    return new;
  end if;

  if new.special_outcome = 'disqualification' then
    if new.awarded_points_a = new.awarded_points_b then
      raise exception 'A disqualified match needs different awarded points to produce a winner.';
    end if;
    return new;
  end if;

  if new.special_outcome = 'both_lose' then
    raise exception 'A knockout or playoff match cannot finish undecided.';
  end if;

  select
    count(*) filter (where outcome = 'win_a'),
    count(*) filter (where outcome = 'win_b')
    into v_wins_a, v_wins_b
    from public.match_rounds
    where match_id = new.id;

  if v_wins_a <> v_wins_b then
    return new;
  end if;

  select
    coalesce(sum(points) filter (where team_id = new.team_a_id), 0),
    coalesce(sum(points) filter (where team_id = new.team_b_id), 0)
    into v_mg_a, v_mg_b
    from public.mini_game_scores
    where match_id = new.id;

  if v_mg_a <> v_mg_b then
    return new;
  end if;

  raise exception 'A knockout or playoff match cannot finish without a winner.';
end;
$$;

create trigger matches_ensure_decided
  before update of status on public.matches
  for each row
  when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public.ensure_match_decided();

-- Groups only exist in the group phase.
create or replace function public.validate_group_phase()
returns trigger
language plpgsql
as $$
declare
  v_key text;
begin
  select key::text into v_key from public.phases where id = new.phase_id;

  if v_key is distinct from 'group' then
    raise exception 'Groups can only be created in the group phase.';
  end if;

  return new;
end;
$$;

create trigger groups_validate_phase
  before insert or update on public.groups
  for each row execute function public.validate_group_phase();

-- Deferred check: every group must end with exactly three teams, one per level.
create or replace function public.check_group_composition()
returns trigger
language plpgsql
as $$
declare
  v_total integer;
  v_levels integer;
begin
  select
    count(*),
    count(distinct t.level)
    into v_total, v_levels
    from public.group_members gm
    join public.teams t on t.id = gm.team_id
    where gm.group_id = new.group_id;

  if v_total <> 3 or v_levels <> 3 then
    raise exception 'Group % must contain exactly 3 teams, one each at level 1 (Shogun), 2 (Samurai), and 3 (Ashigaru).', new.group_id;
  end if;

  return null;
end;
$$;

create constraint trigger group_members_complete
  after insert on public.group_members
  deferrable initially deferred
  for each row execute function public.check_group_composition();
