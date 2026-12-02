-- Access helpers used by RLS policies and guard triggers.
-- SECURITY DEFINER so they can read profiles without recursive RLS.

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

-- Admin can write results anywhere. Jury can write only for the dohyo they
-- are assigned to. Everyone else is refused.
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
        or (p.role = 'jury' and p.arena_id is not null and p.arena_id = m.arena_id)
      )
  )
$$;

-- A warning must be written for a match the user may write, and a jury member
-- may only sign their own warnings. Admins may record on behalf of anyone.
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
       public.app_role() = 'admin'
       or p_issued_by = auth.uid()
     )
$$;
