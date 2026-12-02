-- Row-level security. Competition data is readable by everyone, including the
-- public screen. Writes are limited by role and, for jury, by assigned dohyo.
-- Audit entries are readable by admins only and are written by triggers.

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

-- Public read: the big screen has no login.
create policy public_read on public.arenas
  for select to anon, authenticated using (true);

create policy public_read on public.phases
  for select to anon, authenticated using (true);

create policy public_read on public.groups
  for select to anon, authenticated using (true);

create policy public_read on public.group_members
  for select to anon, authenticated using (true);

create policy public_read on public.teams
  for select to anon, authenticated using (true);

create policy public_read on public.matches
  for select to anon, authenticated using (true);

create policy public_read on public.match_rounds
  for select to anon, authenticated using (true);

create policy public_read on public.mini_game_scores
  for select to anon, authenticated using (true);

create policy public_read on public.warnings
  for select to anon, authenticated using (true);

-- Admin writes.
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

-- Organizers may update team check-in/inspection status and call matches.
-- A guard trigger restricts which columns can change.
create policy organizer_update on public.teams
  for update to authenticated
  using (public.is_organizer()) with check (public.is_organizer());

create policy organizer_update on public.matches
  for update to authenticated
  using (public.is_organizer()) with check (public.is_organizer());

-- Jury and admin write results. The helper checks admin, or jury with a
-- matching dohyo. No delete policies: raw results are never deleted.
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
  using (public.can_write_match_results(match_id))
  with check (public.can_write_warning(match_id, issued_by));

-- Profiles: people can read themselves; admins can read and manage all.
create policy self_read on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy admin_insert on public.profiles
  for insert to authenticated
  with check (public.is_admin());

create policy admin_update on public.profiles
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Audit log is append-only through triggers; admins may read it.
create policy admin_read on public.audit_log
  for select to authenticated
  using (public.is_admin());
