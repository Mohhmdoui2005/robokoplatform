-- Audit triggers for groups, group_members, and group draws.

-- Groups: audit create/update/delete
create or replace function public.audit_group_change()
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
      'group',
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
      'group',
      new.id,
      null,
      'create',
      null,
      to_jsonb(new)
    );
    return new;
  end if;

  perform public.write_audit_entry(
    'group',
    new.id,
    null,
    'update',
    to_jsonb(old),
    to_jsonb(new)
  );

  return new;
end;
$$;

create trigger groups_audit
  after insert or update or delete on public.groups
  for each row execute function public.audit_group_change();

-- Group members: audit create/delete (update not expected, PK is (group_id, team_id))
create or replace function public.audit_group_member_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.write_audit_entry(
      'group_member',
      old.group_id,
      null,
      'delete',
      to_jsonb(old),
      null
    );
    return old;
  end if;

  -- INSERT only
  perform public.write_audit_entry(
    'group_member',
    new.group_id,
    null,
    'create',
    null,
    to_jsonb(new)
  );

  return new;
end;
$$;

create trigger group_members_audit
  after insert or delete on public.group_members
  for each row execute function public.audit_group_member_change();

-- Group draw events are logged via write_audit_entry calls in the admin RPCs
-- (admin_lock_group_draw, admin_clear_group_draw). No table trigger needed.