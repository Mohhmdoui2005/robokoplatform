-- The admin match editor may delete a match that has no dependent results.
-- The admin_all policy on public.matches already permits delete for admins;
-- this grant exposes that privilege to the API role. Foreign keys still refuse
-- deletion when rounds, mini-game scores, warnings, or other rows reference it.

grant delete on public.matches to authenticated;
