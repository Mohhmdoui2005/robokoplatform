-- Audit every Phase 1 pairing change made by an admin: create, edit, delete.
-- The snapshot covers the scheduling fields only. Rounds, scores, warnings,
-- and special outcomes already have their own audit triggers.

create or replace function public.audit_match_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' then
    perform public.write_audit_entry(
      'match',
      old.id,
      null,
      'delete',
      to_jsonb(old),
      null
    );
    return old;
  end if;

  v_new := jsonb_build_object(
    'phase_id', new.phase_id,
    'stage', new.stage,
    'group_id', new.group_id,
    'arena_id', new.arena_id,
    'team_a_id', new.team_a_id,
    'team_b_id', new.team_b_id,
    'match_order', new.match_order,
    'status', new.status
  );

  if tg_op = 'INSERT' then
    perform public.write_audit_entry(
      'match',
      new.id,
      new.id,
      'create',
      null,
      v_new
    );
    return new;
  end if;

  v_old := jsonb_build_object(
    'phase_id', old.phase_id,
    'stage', old.stage,
    'group_id', old.group_id,
    'arena_id', old.arena_id,
    'team_a_id', old.team_a_id,
    'team_b_id', old.team_b_id,
    'match_order', old.match_order,
    'status', old.status
  );

  if v_old = v_new then
    return new;
  end if;

  perform public.write_audit_entry(
    'match',
    new.id,
    new.id,
    'update',
    v_old,
    v_new
  );

  return new;
end;
$$;

create trigger matches_audit_pairing
  after insert or update or delete on public.matches
  for each row execute function public.audit_match_change();
