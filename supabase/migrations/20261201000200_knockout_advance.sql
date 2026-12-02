-- Knockout resolution.
--
-- A knockout match is decided by:
--   1. a special outcome (no-show or disqualification);
--   2. round wins, stopping at 2 of 3 or 3 of 5;
--   3. the mini-game when the rounds are tied;
--   4. a decisive sudden-death round when the mini-game is also tied.
--
-- This migration also advances the bracket automatically: once both source
-- matches are finished, the next semi-final or final is created from their
-- winners. The final is the only 5-round match.

------------------------------------------------------------------
-- Winner and completeness helpers
------------------------------------------------------------------

create or replace function public.knockout_match_winner(p_match_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_team_a uuid;
  v_team_b uuid;
  v_special public.special_outcome;
  v_absent uuid;
  v_points_a integer;
  v_points_b integer;
  v_wins_a bigint;
  v_wins_b bigint;
  v_mini_a bigint;
  v_mini_b bigint;
  v_sudden_death public.round_outcome;
begin
  select
    m.team_a_id,
    m.team_b_id,
    m.special_outcome,
    m.special_outcome_team_id,
    m.awarded_points_a,
    m.awarded_points_b
    into
      v_team_a,
      v_team_b,
      v_special,
      v_absent,
      v_points_a,
      v_points_b
    from public.matches m
    where m.id = p_match_id;

  if v_team_a is null then
    return null;
  end if;

  if v_special = 'no_show' then
    if v_absent = v_team_a then
      return v_team_b;
    elsif v_absent = v_team_b then
      return v_team_a;
    end if;
    return null;
  end if;

  if v_special = 'disqualification' then
    if coalesce(v_points_a, 0) > coalesce(v_points_b, 0) then
      return v_team_a;
    elsif coalesce(v_points_b, 0) > coalesce(v_points_a, 0) then
      return v_team_b;
    end if;
    return null;
  end if;

  if v_special = 'both_lose' then
    return null;
  end if;

  select
    count(*) filter (where outcome = 'win_a'),
    count(*) filter (where outcome = 'win_b')
    into v_wins_a, v_wins_b
    from public.match_rounds
    where match_id = p_match_id
      and not is_sudden_death;

  if v_wins_a > v_wins_b then
    return v_team_a;
  elsif v_wins_b > v_wins_a then
    return v_team_b;
  end if;

  select
    coalesce(sum(points) filter (where team_id = v_team_a), 0),
    coalesce(sum(points) filter (where team_id = v_team_b), 0)
    into v_mini_a, v_mini_b
    from public.mini_game_scores
    where match_id = p_match_id;

  if v_mini_a > v_mini_b then
    return v_team_a;
  elsif v_mini_b > v_mini_a then
    return v_team_b;
  end if;

  select outcome
    into v_sudden_death
    from public.match_rounds
    where match_id = p_match_id
      and is_sudden_death
      and outcome <> 'draw'
    order by round_number
    limit 1;

  if v_sudden_death = 'win_a' then
    return v_team_a;
  elsif v_sudden_death = 'win_b' then
    return v_team_b;
  end if;

  return null;
end;
$$;

create or replace function public.knockout_match_is_decided(p_match_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_format smallint;
  v_majority integer;
  v_team_a uuid;
  v_team_b uuid;
  v_special public.special_outcome;
  v_absent uuid;
  v_points_a integer;
  v_points_b integer;
  v_regular_count integer;
  v_wins_a integer;
  v_wins_b integer;
  v_mini_a bigint;
  v_mini_b bigint;
begin
  select
    m.round_format,
    m.team_a_id,
    m.team_b_id,
    m.special_outcome,
    m.special_outcome_team_id,
    m.awarded_points_a,
    m.awarded_points_b
    into
      v_format,
      v_team_a,
      v_team_b,
      v_special,
      v_absent,
      v_points_a,
      v_points_b
    from public.matches m
    where m.id = p_match_id;

  if v_team_a is null then
    return false;
  end if;

  if v_special = 'no_show' then
    return v_absent in (v_team_a, v_team_b);
  end if;

  if v_special = 'disqualification' then
    return coalesce(v_points_a, 0) <> coalesce(v_points_b, 0);
  end if;

  if v_special = 'both_lose' then
    return false;
  end if;

  v_majority := ceil(v_format / 2.0);

  select count(*) into v_regular_count
    from public.match_rounds
    where match_id = p_match_id
      and not is_sudden_death;

  select
    count(*) filter (where outcome = 'win_a'),
    count(*) filter (where outcome = 'win_b')
    into v_wins_a, v_wins_b
    from public.match_rounds
    where match_id = p_match_id
      and not is_sudden_death;

  if v_wins_a >= v_majority or v_wins_b >= v_majority then
    return true;
  end if;

  if v_regular_count < v_format then
    return false;
  end if;

  if v_wins_a <> v_wins_b then
    return true;
  end if;

  select
    coalesce(sum(points) filter (where team_id = v_team_a), 0),
    coalesce(sum(points) filter (where team_id = v_team_b), 0)
    into v_mini_a, v_mini_b
    from public.mini_game_scores
    where match_id = p_match_id;

  if v_mini_a <> v_mini_b then
    return true;
  end if;

  return exists (
    select 1
    from public.match_rounds
    where match_id = p_match_id
      and is_sudden_death
      and outcome <> 'draw'
  );
end;
$$;

------------------------------------------------------------------
-- Replace the finish guard for knockout matches.
--
-- The old guard checked only that round wins or the mini-game differed. It did
-- not require the regular rounds to be complete, so a 1-0 result could finish a
-- 3-round match after one round. The knockout branch now uses the completeness
-- helper above. Playoff handling is unchanged.
------------------------------------------------------------------

create or replace function public.ensure_match_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phase text;
  v_majority integer;
  v_regular_count integer;
  v_wins_a bigint;
  v_wins_b bigint;
  v_mini_a bigint;
  v_mini_b bigint;
begin
  if new.status <> 'finished' or old.status = 'finished' then
    return new;
  end if;

  select key::text into v_phase from public.phases where id = new.phase_id;

  if v_phase = 'knockout' then
    if new.special_outcome = 'both_lose' then
      raise exception 'A knockout match cannot finish undecided.';
    end if;

    if new.special_outcome = 'no_show' then
      if new.special_outcome_team_id in (new.team_a_id, new.team_b_id) then
        return new;
      end if;

      raise exception 'A knockout no-show must name one of the two teams.';
    end if;

    if new.special_outcome = 'disqualification' then
      if coalesce(new.awarded_points_a, 0) <> coalesce(new.awarded_points_b, 0) then
        return new;
      end if;

      raise exception 'A disqualified match needs different awarded points to produce a winner.';
    end if;

    v_majority := ceil(new.round_format / 2.0);

    select
      count(*),
      count(*) filter (where outcome = 'win_a'),
      count(*) filter (where outcome = 'win_b')
      into v_regular_count, v_wins_a, v_wins_b
      from public.match_rounds
      where match_id = new.id
        and not is_sudden_death;

    if v_wins_a >= v_majority or v_wins_b >= v_majority then
      return new;
    end if;

    if v_regular_count < new.round_format then
      raise exception 'A knockout match cannot finish without a winner. Record all % regular rounds.', new.round_format;
    end if;

    if v_wins_a <> v_wins_b then
      return new;
    end if;

    select
      coalesce(sum(points) filter (where team_id = new.team_a_id), 0),
      coalesce(sum(points) filter (where team_id = new.team_b_id), 0)
      into v_mini_a, v_mini_b
      from public.mini_game_scores
      where match_id = new.id;

    if v_mini_a <> v_mini_b then
      return new;
    end if;

    if exists (
      select 1
      from public.match_rounds
      where match_id = new.id
        and is_sudden_death
        and outcome <> 'draw'
    ) then
      return new;
    end if;

    raise exception 'A knockout match cannot finish without a winner. Record a decisive sudden-death round.';
  end if;

  if new.match_type <> 'playoff' then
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
    into v_mini_a, v_mini_b
    from public.mini_game_scores
    where match_id = new.id;

  if v_mini_a <> v_mini_b then
    return new;
  end if;

  raise exception 'A knockout or playoff match cannot finish without a winner.';
end;
$$;

------------------------------------------------------------------
-- Automatic advancement
------------------------------------------------------------------

create or replace function public.advance_knockout_bracket()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phase_key text;
  v_next_key text;
  v_source_a text;
  v_source_b text;
  v_next_stage text;
  v_next_format smallint;
  v_ready integer;
  v_winner_a uuid;
  v_winner_b uuid;
  v_existing_id uuid;
  v_existing_a uuid;
  v_existing_b uuid;
  v_existing_status public.match_status;
  v_has_results boolean;
begin
  if new.bracket_match_key is null or new.status <> 'finished' then
    return new;
  end if;

  select key::text into v_phase_key
    from public.phases
    where id = new.phase_id;

  if v_phase_key <> 'knockout' then
    return new;
  end if;

  if new.bracket_match_key in ('QF1', 'QF2') then
    v_next_key := 'SF1';
    v_source_a := 'QF1';
    v_source_b := 'QF2';
    v_next_stage := 'Semi-final';
    v_next_format := 3;
  elsif new.bracket_match_key in ('QF3', 'QF4') then
    v_next_key := 'SF2';
    v_source_a := 'QF3';
    v_source_b := 'QF4';
    v_next_stage := 'Semi-final';
    v_next_format := 3;
  elsif new.bracket_match_key in ('SF1', 'SF2') then
    v_next_key := 'F';
    v_source_a := 'SF1';
    v_source_b := 'SF2';
    v_next_stage := 'Final';
    v_next_format := 5;
  else
    return new;
  end if;

  select count(*) into v_ready
    from public.matches
    where phase_id = new.phase_id
      and bracket_match_key in (v_source_a, v_source_b)
      and status = 'finished';

  if v_ready < 2 then
    return new;
  end if;

  select public.knockout_match_winner(m.id)
    into v_winner_a
    from public.matches m
    where m.phase_id = new.phase_id
      and m.bracket_match_key = v_source_a;

  select public.knockout_match_winner(m.id)
    into v_winner_b
    from public.matches m
    where m.phase_id = new.phase_id
      and m.bracket_match_key = v_source_b;

  if v_winner_a is null or v_winner_b is null then
    return new;
  end if;

  select m.id, m.team_a_id, m.team_b_id, m.status
    into v_existing_id, v_existing_a, v_existing_b, v_existing_status
    from public.matches m
    where m.phase_id = new.phase_id
      and m.bracket_match_key = v_next_key;

  if v_existing_id is null then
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
      new.phase_id,
      v_next_stage,
      v_winner_a,
      v_winner_b,
      0,
      'scheduled',
      'normal',
      v_next_format,
      v_next_key
    );

    return new;
  end if;

  if v_existing_a = v_winner_a and v_existing_b = v_winner_b then
    return new;
  end if;

  select exists (
    select 1 from public.match_rounds r where r.match_id = v_existing_id
    union all
    select 1 from public.mini_game_scores s where s.match_id = v_existing_id
    union all
    select 1 from public.warnings w where w.match_id = v_existing_id
    union all
    select 1
      from public.matches m
      where m.id = v_existing_id and m.special_outcome is not null
  ) into v_has_results;

  if v_existing_status <> 'scheduled' or v_has_results then
    raise exception 'KNOCKOUT_NEXT_ROUND_STARTED: % already has a result, so its participants cannot change.', v_next_stage;
  end if;

  update public.matches
  set team_a_id = v_winner_a,
      team_b_id = v_winner_b
  where id = v_existing_id;

  return new;
end;
$$;

drop trigger if exists matches_advance_knockout on public.matches;

create trigger matches_advance_knockout
  after update of status on public.matches
  for each row
  when (new.status = 'finished' and old.status is distinct from 'finished')
  execute function public.advance_knockout_bracket();

------------------------------------------------------------------
-- Internal helpers are not callable by clients.
------------------------------------------------------------------

revoke all on function public.knockout_match_winner(uuid) from public, anon, authenticated;
revoke all on function public.knockout_match_is_decided(uuid) from public, anon, authenticated;
revoke all on function public.advance_knockout_bracket() from public, anon, authenticated;
