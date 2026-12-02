-- Audit every team and login change. PIN values are never written to the audit
-- log; a PIN change is recorded as the action "pin_reset" with no secret.

create or replace function public.audit_team_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action public.audit_action;
begin
  if tg_op = 'DELETE' then
    perform public.write_audit_entry(
      'team',
      old.id,
      null,
      'delete',
      to_jsonb(old),
      null
    );
    return old;
  end if;

  if tg_op = 'INSERT' then
    perform public.write_audit_entry(
      'team',
      new.id,
      null,
      'create',
      null,
      to_jsonb(new)
    );
    return new;
  end if;

  v_action := case
    when new.status = 'withdrawn' and old.status is distinct from 'withdrawn'
      then 'withdraw'::public.audit_action
    when new.status = 'disqualified'
      and old.status is distinct from 'disqualified'
      then 'disqualify'::public.audit_action
    else 'update'::public.audit_action
  end;

  perform public.write_audit_entry(
    'team',
    new.id,
    null,
    v_action,
    to_jsonb(old),
    to_jsonb(new)
  );

  return new;
end;
$$;

create trigger teams_audit
  after insert or update or delete on public.teams
  for each row execute function public.audit_team_change();

create or replace function public.audit_team_credential_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action public.audit_action;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' then
    perform public.write_audit_entry(
      'account',
      old.team_id,
      null,
      'delete',
      jsonb_build_object(
        'team_id', old.team_id,
        'user_id', old.user_id,
        'login_code', old.login_code
      ),
      null
    );
    return old;
  end if;

  v_new := jsonb_build_object(
    'team_id', new.team_id,
    'user_id', new.user_id,
    'login_code', new.login_code
  );

  if tg_op = 'INSERT' then
    perform public.write_audit_entry(
      'account',
      new.team_id,
      null,
      'create',
      null,
      v_new
    );
    return new;
  end if;

  v_old := jsonb_build_object(
    'team_id', old.team_id,
    'user_id', old.user_id,
    'login_code', old.login_code
  );

  if old.pin is distinct from new.pin
     and old.login_code = new.login_code
     and old.user_id = new.user_id then
    v_action := 'pin_reset'::public.audit_action;
  else
    v_action := 'update'::public.audit_action;
  end if;

  perform public.write_audit_entry(
    'account',
    new.team_id,
    null,
    v_action,
    v_old,
    v_new
  );

  return new;
end;
$$;

create trigger team_credentials_audit
  after insert or update or delete on public.team_credentials
  for each row execute function public.audit_team_credential_change();
