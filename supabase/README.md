# Database migrations

Versioned SQL for the Roboko database. Files are applied in filename order and
build the schema from an empty `public` schema.

| File | Creates |
| --- | --- |
| `20261122100000_enums.sql` | All enum types |
| `20261122100100_arenas.sql` | `arenas` |
| `20261122100200_teams.sql` | `teams` |
| `20261122100300_profiles.sql` | `profiles`, one-participant-per-team index |
| `20261122100400_phases.sql` | `phases` |
| `20261122100500_groups.sql` | `groups` |
| `20261122100600_group_members.sql` | `group_members` |
| `20261122100700_matches.sql` | `matches` |
| `20261122100800_match_rounds.sql` | `match_rounds` |
| `20261122100900_mini_game_scores.sql` | `mini_game_scores` |
| `20261122101000_warnings.sql` | `warnings` |
| `20261122101100_audit_log.sql` | `audit_log` |
| `20261122101200_helpers.sql` | `updated_at` triggers, audit writer |
| `20261122101300_audit_triggers.sql` | Audit triggers for results |
| `20261122101400_integrity_triggers.sql` | Round, team, group, and finalization rules |
| `20261122101500_indexes.sql` | Read-path indexes |
| `20261122101600_seed_reference_data.sql` | 6 dohyos, 3 phases |
| `20261129100000_access_helpers.sql` | Role helpers for policies (`app_role`, `is_admin`, `can_write_match_results`, …) |
| `20261129100100_rls_policies.sql` | Row-level security on all 11 tables |
| `20261129100200_grants.sql` | API privileges for `anon` and `authenticated` |
| `20261129100300_write_guards.sql` | Column-level guards for organizer updates |
| `20261130100000_audit_enums.sql` | `team` and `account` audit entities, delete/withdraw/disqualify/pin_reset actions |
| `20261130100100_team_credentials.sql` | `team_credentials` (badge code + stored PIN), case-insensitive team-name index, profile delete policy |
| `20261130100200_team_audit_triggers.sql` | Audit triggers for teams and logins (PIN values never logged) |
| `20261130100300_admin_team_functions.sql` | Admin RPCs: create/update/remove team, create account, withdraw, set PIN |
| `20261130100400_rls_matrix.sql` | Role-aware RLS matrix for every table, including the jury in-progress write window |
| `20261130100500_admin_match_delete.sql` | Admin delete grant for matches; foreign keys still protect matches with results |
| `20261130100600_match_audit_entity.sql` | `match` audit entity |
| `20261130100700_match_audit_triggers.sql` | Audit triggers for match pairing create/edit/delete |
| `20261130100750_group_audit_entities.sql` | `group`, `group_member`, `group_draw` audit entities and draw actions |
| `20261130100800_phase1_lock_and_levels.sql` | Lock Phase 1 from computed standings, assign levels (Shogun/Samurai/Ashigaru), block on unresolved cutoff tie |
| `20261130100900_group_draw_and_matches.sql` | Preview/lock group draw, create 15 group matches, clear draw |
| `20261130101100_group_audit_triggers.sql` | Audit triggers for groups, group_members, group draw events |

## Option A — Supabase CLI (recommended)

Requires Node.js 20+ and a Supabase project.

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

`db push` applies every pending file in `supabase/migrations` in timestamp
order. Check what is applied with:

```bash
npx supabase migration list
```

If the CLI says the project is not initialised, run `npx supabase init` once.
It creates `supabase/config.toml` and leaves existing migrations in place.

## Option B — Dashboard SQL editor

Open **SQL Editor** in the Supabase dashboard and run each file **one at a
time**, in filename order. Do not re-run a file that already succeeded.

Run these against Supabase, not a generic Postgres database: the migrations
reference `auth.users` and `auth.uid()`, which Supabase provides.

## Admin function

Creating and deleting Supabase Auth users needs the service-role key, which must
never reach the browser. The `admin-teams` Edge Function holds that key, checks
that the caller's profile is an admin, and then calls the admin RPCs with the
caller's own JWT so the audit log names the real admin.

Deploy it after the migrations:

```bash
npx supabase functions deploy admin-teams
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are injected
into hosted functions automatically; do not set them as secrets yourself. The
function is configured with `verify_jwt = false` in `supabase/config.toml`
because it performs its own token check and returns CORS preflight responses.
Against the local stack, `npx supabase functions serve admin-teams` injects the
same variables automatically.

### Team logins

Each team login is an `auth.users` row with the synthetic address
`<code>@badge.roboko.invalid`; the PIN is the password. `team_credentials` keeps
the code and PIN so an admin can reprint or export them. PINs are stored in
plain text by explicit choice, and only admins can read the table through RLS.
Every team and login change is audited; a PIN change is recorded as `pin_reset`
without the value.

The PIN is also the Supabase Auth password. Keep the project's minimum password
length at 6 (the default). If leaked-password protection is enabled, it can
reject common 6-digit PINs when an account is created or reset.

Removing a team with no matches deletes its login and row. A team with matches
is marked `withdrawn` instead. Withdrawing or disqualifying keeps finished
matches and records a no-show for every unplayed match, so results stay intact.
The UI previews this and requires confirmation before applying it.

> On an existing project, make sure team names are unique ignoring case before
> applying `20261130100100_team_credentials.sql`. Its `teams_name_lower_unique`
> index rejects existing names that differ only by case.

## Phase 1 lock and group phase

The admin **Groups** page drives the transition out of Phase 1 in three steps.

1. **Lock Phase 1.** The app derives the standings from raw rounds, mini-game
   scores, warnings, and special outcomes (`src/lib/standings.ts`) and sends the
   computed payload to `admin_lock_phase1_with_standings(jsonb)`. The RPC refuses
   to run while `cutoff.unresolvedTie` is true, validates that exactly
   `least(15, team count)` qualified teams are distinct real teams, and assigns
   level 1 to positions 1–5, level 2 to 6–10, and level 3 to 11–15 in standings
   order. Re-locking is allowed to correct a mistake only before the group draw
   exists.
2. **Draw groups.** `admin_preview_group_draw()` shuffles each level and returns
   five groups A–E of one team per level. It does not save anything; the page can
   redo the draw as often as the admin likes. `admin_lock_group_draw(groups)`
   validates 15 distinct teams, five unique labels, and that each team sits in
   the slot matching its level, then writes the groups and members. The draw is
   audited as `group_draw` / `group_draw_locked`.
3. **Create and schedule matches.** `admin_create_group_matches()` creates three
   round-robin matches per group (15 total) with `stage = 'Group'`,
   `match_type = 'normal'`, and no arena or order. The admin then sets arena and
   order on the Groups page. Back-to-back slots are flagged before saving but do
   not block it.

`admin_clear_group_draw()` removes the matches, members, and groups and audits a
`group_draw_cleared` entry. It refuses once a group match is finished, has a
special outcome, or has any rounds, mini-game scores, or warnings. Levels stay
assigned; clear the draw, then re-lock Phase 1 if the levels themselves need to
change.

## Rebuilding from scratch

Point a new Supabase project at this folder and run `db push`, or apply the
files in order on a fresh project. The migrations expect an empty `public`
schema and do not include rollback scripts.

## Access model

- **Public screen (`anon`)** reads arenas, phases, groups, group members, teams,
  matches, rounds, and mini-game scores. It cannot read warnings, profiles,
  accounts, or the audit log, and it cannot write anything.
- **Participants** read the competition data needed for matches and standings
  (arenas, phases, groups, group members, teams, matches, rounds, mini-game
  scores) and their own profile. They cannot read warnings, the audit log, or
  accounts, and every write is refused by policy.
- **Jury** reads competition data and warnings. It may insert or update rounds,
  mini-game scores, and its own warnings only for matches on its assigned Dohyo
  and only while the match status is `in_progress`.
- **Organizers** read all competition data, warnings, and profiles. They may
  update only `matches.status` and `teams.status`; triggers reject any other
  column change, so they cannot set special outcomes, disqualify a team, or
  touch rounds, scores, and warnings.
- **Admins** manage reference data, teams, profiles, accounts, and matches, and
  may correct results in any match status. Matches are created, edited, and
  deleted only while they have no recorded results; foreign keys refuse the
  delete otherwise. Pairing changes are audited. They read the audit log but
  cannot write it directly.
- **`audit_log`** is written by security-definer triggers and readable by admins.
  No API role can insert, update, or delete audit rows, and `write_audit_entry`
  is revoked from API roles.
- **`team_credentials`** is admin-only.

See [access-checklist.md](./access-checklist.md) for the per-role verification
checklist.

## Current boundaries

- **Playoffs:** sudden-death rounds are knockout-only. A playoff that is tied
  on rounds and mini-game cannot be marked finished until the playoff tie
  mechanism is decided.
- **Five-round format** is allowed only when `stage` is `Final` (case
  insensitive, trimmed). All other matches use 3.
- Audit entries written from the SQL editor have no signed-in user and are
  attributed to `system`.
