-- Admin-only operations for team logins. These are SECURITY DEFINER so team,
-- profile, and credential rows can be changed together, but every function
-- checks public.is_admin() first. The Edge Function calls them with the admin's
-- own JWT, so audit triggers record the real actor.
--
-- Error messages are stable tokens (HAS_MATCHES, IN_GROUP, …) that the Edge
-- Function maps to user-facing text.

create or replace function public.admin_create_team(
  p_name text,
  p_code text,
  p_pin text,
  p_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(p_name);
  v_code text := lower(trim(p_code));
  v_team_id uuid;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if v_name is null or length(v_name) = 0 then
    raise exception 'NAME_REQUIRED';
  end if;
  if v_code is null
     or v_code !~ '^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$' then
    raise exception 'INVALID_CODE';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then
    raise exception 'INVALID_PIN';
  end if;
  if p_user_id is null then
    raise exception 'USER_REQUIRED';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'ACCOUNT_EXISTS';
  end if;

  insert into public.teams (name) values (v_name) returning id into v_team_id;

  insert into public.profiles (id, role, display_name, team_id)
  values (p_user_id, 'participant', v_name, v_team_id);

  insert into public.team_credentials (team_id, user_id, login_code, pin)
  values (v_team_id, p_user_id, v_code, p_pin);

  return v_team_id;
end;
$$;

create or replace function public.admin_create_account(
  p_team_id uuid,
  p_code text,
  p_pin text,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_code text := lower(trim(p_code));
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select name into v_name from public.teams where id = p_team_id;
  if v_name is null then
    raise exception 'TEAM_NOT_FOUND';
  end if;
  if v_code is null
     or v_code !~ '^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$' then
    raise exception 'INVALID_CODE';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then
    raise exception 'INVALID_PIN';
  end if;
  if p_user_id is null then
    raise exception 'USER_REQUIRED';
  end if;
  if exists (
    select 1 from public.profiles
    where team_id = p_team_id and role = 'participant'
  ) then
    raise exception 'ACCOUNT_EXISTS';
  end if;

  insert into public.profiles (id, role, display_name, team_id)
  values (p_user_id, 'participant', v_name, p_team_id);

  insert into public.team_credentials (team_id, user_id, login_code, pin)
  values (p_team_id, p_user_id, v_code, p_pin);
end;
$$;

create or replace function public.admin_update_team(
  p_team_id uuid,
  p_name text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(p_name);
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if v_name is null or length(v_name) = 0 then
    raise exception 'NAME_REQUIRED';
  end if;

  update public.teams set name = v_name where id = p_team_id;
  if not found then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  update public.profiles
    set display_name = v_name
    where team_id = p_team_id and role = 'participant';
end;
$$;

-- Removal is allowed only when the team has no matches and is not in a group.
-- This deletes the credential row and profile through the admin's session (so
-- the audit rows name the admin), then returns the auth user id for the Edge
-- Function to delete from Supabase Auth.
create or replace function public.admin_remove_team_login(p_team_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if not exists (select 1 from public.teams where id = p_team_id) then
    raise exception 'TEAM_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.matches
    where team_a_id = p_team_id or team_b_id = p_team_id
  ) then
    raise exception 'HAS_MATCHES';
  end if;
  if exists (
    select 1 from public.group_members where team_id = p_team_id
  ) then
    raise exception 'IN_GROUP';
  end if;

  select id into v_user_id
    from public.profiles
    where team_id = p_team_id and role = 'participant'
    limit 1;

  delete from public.team_credentials where team_id = p_team_id;
  delete from public.profiles
    where team_id = p_team_id and role = 'participant';

  return v_user_id;
end;
$$;

create or replace function public.admin_delete_team(p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if not exists (select 1 from public.teams where id = p_team_id) then
    raise exception 'TEAM_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.matches
    where team_a_id = p_team_id or team_b_id = p_team_id
  ) then
    raise exception 'HAS_MATCHES';
  end if;
  if exists (
    select 1 from public.group_members where team_id = p_team_id
  ) then
    raise exception 'IN_GROUP';
  end if;

  -- Explicit so a direct call still audits the login deletion as the admin.
  delete from public.team_credentials where team_id = p_team_id;
  delete from public.profiles
    where team_id = p_team_id and role = 'participant';

  delete from public.teams where id = p_team_id;
end;
$$;

-- Withdrawal / disqualification.
--
-- Preview (p_confirm = false) never changes anything; it returns the number of
-- finished matches that would keep their results and the number of unplayed
-- matches that would become 3-0 walkovers for the opponent.
--
-- With p_confirm = true, finished matches are left untouched. Every unfinished
-- match is finished as a no-show for this team, which the scoring rules already
-- define: opponent 3 points, withdrawn team 0, mini-game 0 both.
create or replace function public.admin_withdraw_team(
  p_team_id uuid,
  p_status text,
  p_confirm boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_finished integer;
  v_unfinished integer;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_status not in ('withdrawn', 'disqualified') then
    raise exception 'INVALID_STATUS';
  end if;
  if not exists (select 1 from public.teams where id = p_team_id) then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  select
    count(*) filter (where status = 'finished'),
    count(*) filter (where status <> 'finished')
    into v_finished, v_unfinished
    from public.matches
    where team_a_id = p_team_id or team_b_id = p_team_id;

  if not p_confirm and (v_finished + v_unfinished) > 0 then
    return jsonb_build_object(
      'applied', false,
      'needs_confirmation', true,
      'finished_kept', v_finished,
      'walkovers', v_unfinished
    );
  end if;

  if v_unfinished > 0 then
    if exists (
      select 1
      from public.matches m
      where (m.team_a_id = p_team_id or m.team_b_id = p_team_id)
        and m.status <> 'finished'
        and (
          exists (select 1 from public.match_rounds r where r.match_id = m.id)
          or exists (select 1 from public.mini_game_scores s where s.match_id = m.id)
          or exists (select 1 from public.warnings w where w.match_id = m.id)
        )
    ) then
      raise exception 'UNFINISHED_RESULTS';
    end if;

    if exists (
      select 1
      from public.matches m
      where (m.team_a_id = p_team_id or m.team_b_id = p_team_id)
        and m.status <> 'finished'
        and m.special_outcome is not null
    ) then
      raise exception 'UNFINISHED_OUTCOME';
    end if;

    update public.matches
      set status = 'finished',
          special_outcome = 'no_show',
          special_outcome_team_id = p_team_id
      where (team_a_id = p_team_id or team_b_id = p_team_id)
        and status <> 'finished';
  end if;

  update public.teams
    set status = p_status::public.team_status
    where id = p_team_id;

  return jsonb_build_object(
    'applied', true,
    'needs_confirmation', false,
    'finished_kept', v_finished,
    'walkovers', v_unfinished
  );
end;
$$;

-- Backfills a credential row for a login created manually in the dashboard.
-- The Edge Function derives the code from the auth email first.
create or replace function public.admin_upsert_credentials(
  p_team_id uuid,
  p_code text,
  p_pin text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_code text := lower(trim(p_code));
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if v_code is null
     or v_code !~ '^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$' then
    raise exception 'INVALID_CODE';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then
    raise exception 'INVALID_PIN';
  end if;

  select id into v_user_id
    from public.profiles
    where team_id = p_team_id and role = 'participant'
    limit 1;

  if v_user_id is null then
    raise exception 'NO_ACCOUNT';
  end if;

  insert into public.team_credentials (team_id, user_id, login_code, pin)
  values (p_team_id, v_user_id, v_code, p_pin)
  on conflict (team_id) do update
    set user_id = excluded.user_id,
        login_code = excluded.login_code,
        pin = excluded.pin;
end;
$$;

-- Mirrors a PIN change in team_credentials. The Edge Function changes the auth
-- password first and calls this second; calling it alone would only update the
-- printable record.
create or replace function public.admin_set_pin(p_team_id uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then
    raise exception 'INVALID_PIN';
  end if;

  update public.team_credentials set pin = p_pin where team_id = p_team_id;
  if not found then
    raise exception 'NO_ACCOUNT';
  end if;
end;
$$;

-- Creates a jury or organizer profile linked to an auth user.
-- Called by the Edge Function after creating the auth user.
create or replace function public.admin_create_staff_profile(
  p_user_id uuid,
  p_role public.profile_role,
  p_display_name text,
  p_arena_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_user_id is null then
    raise exception 'USER_REQUIRED';
  end if;
  if p_role not in ('jury', 'organizer') then
    raise exception 'INVALID_ROLE';
  end if;
  if p_display_name is null or trim(p_display_name) = '' then
    raise exception 'NAME_REQUIRED';
  end if;
  if p_role = 'jury' and p_arena_id is null then
    raise exception 'MISSING_ARENA';
  end if;
  if p_role = 'organizer' and p_arena_id is not null then
    raise exception 'ORG_NO_ARENA';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'ACCOUNT_EXISTS';
  end if;

  insert into public.profiles (id, role, display_name, arena_id, team_id)
  values (p_user_id, p_role, trim(p_display_name),
          case when p_role = 'jury' then p_arena_id else null end,
          null);
end;
$$;

revoke all on function public.admin_create_team(text, text, text, uuid)
  from public, anon;
revoke all on function public.admin_create_account(uuid, text, text, uuid)
  from public, anon;
revoke all on function public.admin_update_team(uuid, text)
  from public, anon;
revoke all on function public.admin_remove_team_login(uuid)
  from public, anon;
revoke all on function public.admin_delete_team(uuid)
  from public, anon;
revoke all on function public.admin_withdraw_team(uuid, text, boolean)
  from public, anon;
revoke all on function public.admin_upsert_credentials(uuid, text, text)
  from public, anon;
revoke all on function public.admin_set_pin(uuid, text)
  from public, anon;
revoke all on function public.admin_create_staff_profile(uuid, public.profile_role, text, uuid)
  from public, anon;

grant execute on function public.admin_create_team(text, text, text, uuid)
  to authenticated;
grant execute on function public.admin_create_account(uuid, text, text, uuid)
  to authenticated;
grant execute on function public.admin_update_team(uuid, text)
  to authenticated;
grant execute on function public.admin_remove_team_login(uuid)
  to authenticated;
grant execute on function public.admin_delete_team(uuid)
  to authenticated;
grant execute on function public.admin_withdraw_team(uuid, text, boolean)
  to authenticated;
grant execute on function public.admin_upsert_credentials(uuid, text, text)
  to authenticated;
grant execute on function public.admin_set_pin(uuid, text)
  to authenticated;
grant execute on function public.admin_create_staff_profile(uuid, public.profile_role, text, uuid)
  to authenticated;
