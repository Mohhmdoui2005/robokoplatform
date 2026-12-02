-- Shared helpers: updated_at maintenance and the audit-entry writer.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger teams_set_updated_at
  before update on public.teams
  for each row execute function public.set_updated_at();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger matches_set_updated_at
  before update on public.matches
  for each row execute function public.set_updated_at();

create trigger match_rounds_set_updated_at
  before update on public.match_rounds
  for each row execute function public.set_updated_at();

create trigger mini_game_scores_set_updated_at
  before update on public.mini_game_scores
  for each row execute function public.set_updated_at();

create trigger warnings_set_updated_at
  before update on public.warnings
  for each row execute function public.set_updated_at();

-- Writes one audit row. actor_id is the signed-in profile when one exists;
-- otherwise the change is attributed to "system" (SQL editor, migrations).
create or replace function public.write_audit_entry(
  p_entity_type public.audit_entity,
  p_entity_id uuid,
  p_match_id uuid,
  p_action public.audit_action,
  p_old_value jsonb,
  p_new_value jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_label text;
begin
  if v_actor is not null then
    select p.display_name
      into v_label
      from public.profiles p
      where p.id = v_actor;

    if v_label is null then
      v_actor := null;
    end if;
  end if;

  insert into public.audit_log (
    actor_id,
    actor_label,
    action,
    entity_type,
    entity_id,
    match_id,
    old_value,
    new_value
  )
  values (
    v_actor,
    coalesce(v_label, 'system'),
    p_action,
    p_entity_type,
    p_entity_id,
    p_match_id,
    p_old_value,
    p_new_value
  );
end;
$$;

revoke all on function public.write_audit_entry(
  public.audit_entity,
  uuid,
  uuid,
  public.audit_action,
  jsonb,
  jsonb
) from public;

revoke all on function public.write_audit_entry(
  public.audit_entity,
  uuid,
  uuid,
  public.audit_action,
  jsonb,
  jsonb
) from anon, authenticated;
