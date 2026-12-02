-- Audit triggers. Every insert or update of a round, mini-game score, or
-- warning, and every change to a match's special outcome, writes an entry
-- with actor, action, old value, and new value.

create or replace function public.audit_result_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entity public.audit_entity;
begin
  v_entity := (
    case tg_table_name
      when 'match_rounds' then 'round'
      when 'mini_game_scores' then 'mini_game_score'
      when 'warnings' then 'warning'
    end
  )::public.audit_entity;

  if tg_op = 'INSERT' then
    perform public.write_audit_entry(
      v_entity,
      new.id,
      new.match_id,
      'create',
      null,
      to_jsonb(new)
    );
  else
    perform public.write_audit_entry(
      v_entity,
      new.id,
      new.match_id,
      'update',
      to_jsonb(old),
      to_jsonb(new)
    );
  end if;

  return new;
end;
$$;

create trigger match_rounds_audit
  after insert or update on public.match_rounds
  for each row execute function public.audit_result_row();

create trigger mini_game_scores_audit
  after insert or update on public.mini_game_scores
  for each row execute function public.audit_result_row();

create trigger warnings_audit
  after insert or update on public.warnings
  for each row execute function public.audit_result_row();

-- Special outcomes live on the match row, so only the four relevant columns
-- are snapshotted. Setting, changing, or clearing them is audited.

create or replace function public.audit_special_outcome_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  v_new := jsonb_build_object(
    'special_outcome', new.special_outcome,
    'special_outcome_team_id', new.special_outcome_team_id,
    'awarded_points_a', new.awarded_points_a,
    'awarded_points_b', new.awarded_points_b
  );

  if tg_op = 'INSERT' then
    if new.special_outcome is null then
      return new;
    end if;

    perform public.write_audit_entry(
      'special_outcome',
      new.id,
      new.id,
      'create',
      null,
      v_new
    );
    return new;
  end if;

  v_old := jsonb_build_object(
    'special_outcome', old.special_outcome,
    'special_outcome_team_id', old.special_outcome_team_id,
    'awarded_points_a', old.awarded_points_a,
    'awarded_points_b', old.awarded_points_b
  );

  if v_old = v_new then
    return new;
  end if;

  perform public.write_audit_entry(
    'special_outcome',
    new.id,
    new.id,
    'update',
    v_old,
    v_new
  );

  return new;
end;
$$;

create trigger matches_audit_special_outcome
  after insert or update on public.matches
  for each row execute function public.audit_special_outcome_change();
