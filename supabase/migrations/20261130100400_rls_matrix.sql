-- Role-aware row-level security matrix.
--
-- Replaces the permissive public_read policies from
-- 20261129100100_rls_policies.sql with one policy per role and purpose.
--
-- Read model:
--   anon (big screen)  competition data only, no warnings/profiles/accounts/audit
--   participant        competition data needed for matches and standings
--   jury               competition data plus warnings
--   organizer          all competition data, profiles (read-only)
--   admin              everything, including audit log and team credentials
--
-- Write model:
--   participant        nothing
--   jury               rounds, mini-game scores, warnings for its own dohyo,
--                      only while the match status is in_progress
--   organizer          matches.status and teams check-in/inspection status only
--   admin              everything except direct audit_log writes
--
-- The audit log stays append-only through SECURITY DEFINER triggers.

------------------------------------------------------------------
-- Access helpers
--
-- Kept here as well so this migration can repair a database where the
-- 20261129100000 helpers were skipped. They are SECURITY DEFINER so policy
-- checks do not recurse through profiles RLS.
------------------------------------------------------------------

create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role::text
  from public.profiles p
  where p.id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.app_role() = 'admin'
$$;

create or replace function public.is_organizer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.app_role() = 'organizer'
$$;

create or replace function public.is_jury()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.app_role() = 'jury'
$$;

create or replace function public.current_team_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.team_id
  from public.profiles p
  where p.id = auth.uid()
$$;

create or replace function public.current_arena_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.arena_id
  from public.profiles p
  where p.id = auth.uid()
$$;

-- Admin may write results for any match, in any status.
-- Jury may write only for its own arena and only while the match is live.
-- Everyone else is refused.
create or replace function public.can_write_match_results(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.matches m on m.id = p_match_id
    where p.id = auth.uid()
      and (
        p.role = 'admin'
        or (
          p.role = 'jury'
          and p.arena_id is not null
          and p.arena_id = m.arena_id
          and m.status = 'in_progress'
        )
      )
  )
$$;

-- A warning must be written for a writable match, and a jury member may only
-- sign their own warnings. Admins may record on behalf of anyone.
create or replace function public.can_write_warning(
  p_match_id uuid,
  p_issued_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_write_match_results(p_match_id)
     and (
       public.is_admin()
       or p_issued_by = auth.uid()
     )
$$;

------------------------------------------------------------------
-- Enable RLS on every table. Idempotent.
------------------------------------------------------------------

alter table public.arenas enable row level security;
alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.phases enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.matches enable row level security;
alter table public.match_rounds enable row level security;
alter table public.mini_game_scores enable row level security;
alter table public.warnings enable row level security;
alter table public.audit_log enable row level security;
alter table public.team_credentials enable row level security;

------------------------------------------------------------------
-- Remove the previous policy set.
------------------------------------------------------------------

drop policy if exists public_read on public.arenas;
drop policy if exists public_read on public.phases;
drop policy if exists public_read on public.groups;
drop policy if exists public_read on public.group_members;
drop policy if exists public_read on public.teams;
drop policy if exists public_read on public.matches;
drop policy if exists public_read on public.match_rounds;
drop policy if exists public_read on public.mini_game_scores;
drop policy if exists public_read on public.warnings;

drop policy if exists admin_all on public.arenas;
drop policy if exists admin_all on public.phases;
drop policy if exists admin_all on public.groups;
drop policy if exists admin_all on public.group_members;
drop policy if exists admin_all on public.teams;
drop policy if exists admin_all on public.matches;
drop policy if exists admin_all on public.team_credentials;

drop policy if exists organizer_update on public.teams;
drop policy if exists organizer_update on public.matches;

drop policy if exists result_insert on public.match_rounds;
drop policy if exists result_update on public.match_rounds;
drop policy if exists result_insert on public.mini_game_scores;
drop policy if exists result_update on public.mini_game_scores;

drop policy if exists warning_insert on public.warnings;
drop policy if exists warning_update on public.warnings;

drop policy if exists self_read on public.profiles;
drop policy if exists admin_insert on public.profiles;
drop policy if exists admin_update on public.profiles;
drop policy if exists admin_delete on public.profiles;

drop policy if exists admin_read on public.audit_log;

------------------------------------------------------------------
-- Big screen (anon): read-only competition data.
--
-- No warnings, profiles, credentials, or audit log. The screen never writes.
------------------------------------------------------------------

create policy screen_read on public.arenas
  for select to anon using (true);

create policy screen_read on public.phases
  for select to anon using (true);

create policy screen_read on public.groups
  for select to anon using (true);

create policy screen_read on public.group_members
  for select to anon using (true);

create policy screen_read on public.teams
  for select to anon using (true);

create policy screen_read on public.matches
  for select to anon using (true);

create policy screen_read on public.match_rounds
  for select to anon using (true);

create policy screen_read on public.mini_game_scores
  for select to anon using (true);

------------------------------------------------------------------
-- Signed-in competition reads.
--
-- Everyone with a profile may read the schedule, teams, groups, and raw
-- results. Participants need match_rounds and mini_game_scores to compute
-- standings. Warnings are official records and are staff-only.
------------------------------------------------------------------

create policy competition_read on public.arenas
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.phases
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.groups
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.group_members
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.teams
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.matches
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.match_rounds
  for select to authenticated using (public.app_role() is not null);

create policy competition_read on public.mini_game_scores
  for select to authenticated using (public.app_role() is not null);

create policy warnings_read on public.warnings
  for select to authenticated
  using (
    public.is_admin()
    or public.is_organizer()
    or public.is_jury()
  );

------------------------------------------------------------------
-- Admin writes.
------------------------------------------------------------------

create policy admin_all on public.arenas
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.phases
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.groups
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.group_members
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.teams
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.matches
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy admin_all on public.team_credentials
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

------------------------------------------------------------------
-- Profiles: self and organizers may read; only admins may write.
------------------------------------------------------------------

create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or public.is_admin()
    or public.is_organizer()
  );

create policy profiles_admin_insert on public.profiles
  for insert to authenticated
  with check (public.is_admin());

create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy profiles_admin_delete on public.profiles
  for delete to authenticated
  using (public.is_admin());

------------------------------------------------------------------
-- Organizer writes: the guard triggers restrict which columns may change.
------------------------------------------------------------------

create policy organizer_update on public.teams
  for update to authenticated
  using (public.is_organizer()) with check (public.is_organizer());

create policy organizer_update on public.matches
  for update to authenticated
  using (public.is_organizer()) with check (public.is_organizer());

------------------------------------------------------------------
-- Result writes: admin anywhere, jury only for its arena while in progress.
-- No delete policies: raw results are corrected, never deleted.
------------------------------------------------------------------

create policy result_insert on public.match_rounds
  for insert to authenticated
  with check (public.can_write_match_results(match_id));

create policy result_update on public.match_rounds
  for update to authenticated
  using (public.can_write_match_results(match_id))
  with check (public.can_write_match_results(match_id));

create policy result_insert on public.mini_game_scores
  for insert to authenticated
  with check (public.can_write_match_results(match_id));

create policy result_update on public.mini_game_scores
  for update to authenticated
  using (public.can_write_match_results(match_id))
  with check (public.can_write_match_results(match_id));

create policy warning_insert on public.warnings
  for insert to authenticated
  with check (public.can_write_warning(match_id, issued_by));

create policy warning_update on public.warnings
  for update to authenticated
  using (
    public.can_write_match_results(match_id)
    and (public.is_admin() or issued_by = auth.uid())
  )
  with check (public.can_write_warning(match_id, issued_by));

------------------------------------------------------------------
-- Audit log: read-only for admins; written only by triggers.
------------------------------------------------------------------

create policy admin_read on public.audit_log
  for select to authenticated
  using (public.is_admin());

------------------------------------------------------------------
-- Privilege hardening.
------------------------------------------------------------------

-- Idempotent grants so this matrix also works on a database where the
-- 20261129100200 grants file was skipped. No role gets more than its policy
-- allows.
grant usage on schema public to anon, authenticated;

grant execute on function public.app_role() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_organizer() to anon, authenticated;
grant execute on function public.is_jury() to anon, authenticated;
grant execute on function public.current_team_id() to anon, authenticated;
grant execute on function public.current_arena_id() to anon, authenticated;
grant execute on function public.can_write_match_results(uuid)
  to anon, authenticated;
grant execute on function public.can_write_warning(uuid, uuid)
  to anon, authenticated;

grant select on public.arenas,
  public.phases,
  public.groups,
  public.group_members,
  public.teams,
  public.matches,
  public.match_rounds,
  public.mini_game_scores
  to anon, authenticated;

grant select on public.warnings to authenticated;

grant select, insert, update, delete on public.arenas,
  public.phases,
  public.groups,
  public.group_members,
  public.teams
  to authenticated;

-- Matches: create and edit, but no delete. A match with results is protected by
-- foreign keys, and removing matches is not part of the role brief.
grant insert, update on public.matches to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant delete on public.profiles to authenticated;

grant insert, update on public.match_rounds,
  public.mini_game_scores,
  public.warnings
  to authenticated;

grant select on public.audit_log to authenticated;

grant select, insert, update, delete on public.team_credentials
  to authenticated;

-- The big screen does not need warnings or any account/audit data.
revoke select on public.warnings from anon;
revoke select on public.profiles from anon;
revoke select on public.audit_log from anon;
revoke select on public.team_credentials from anon;

-- Nobody may write the audit log directly.
revoke insert, update, delete on public.audit_log from anon, authenticated;
revoke execute on function public.write_audit_entry(
  public.audit_entity,
  uuid,
  uuid,
  public.audit_action,
  jsonb,
  jsonb
) from public, anon, authenticated;
