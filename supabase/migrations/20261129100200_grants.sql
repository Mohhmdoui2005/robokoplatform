-- API privileges. Applied after RLS is enabled, so tables are never exposed
-- without policies. anon is the public screen; authenticated is every login.

grant usage on schema public to anon, authenticated;

-- Public read.
grant select on public.arenas,
  public.phases,
  public.groups,
  public.group_members,
  public.teams,
  public.matches,
  public.match_rounds,
  public.mini_game_scores,
  public.warnings
  to anon, authenticated;

-- Signed-in users can read profiles allowed by policy, and admins can manage
-- profile rows.
grant select, insert, update on public.profiles to authenticated;

-- Admin-managed reference data and team rows.
grant insert, update, delete on public.arenas,
  public.phases,
  public.groups,
  public.group_members,
  public.teams
  to authenticated;

-- Matches: admin inserts; admin and organizer update (guarded by trigger).
grant insert, update on public.matches to authenticated;

-- Results: admin and jury insert/update; never delete.
grant insert, update on public.match_rounds,
  public.mini_game_scores,
  public.warnings
  to authenticated;

-- Audit log: read-only for admins; triggers do the writing.
grant select on public.audit_log to authenticated;

-- Helper functions used by policies.
grant execute on function public.app_role() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_organizer() to anon, authenticated;
grant execute on function public.is_jury() to anon, authenticated;
grant execute on function public.current_team_id() to anon, authenticated;
grant execute on function public.current_arena_id() to anon, authenticated;
grant execute on function public.can_write_match_results(uuid) to anon, authenticated;
grant execute on function public.can_write_warning(uuid, uuid) to anon, authenticated;
