# Access control checklist

Manual verification guide for `20261130100400_rls_matrix.sql` and the
`20261130100500`–`20261130100700` match delete/audit follow-ups. Run it after
the schema, access helpers, and policies are applied.

The SQL editor connects as `postgres`, which bypasses RLS. Use the role
simulation below or sign in to the app as each test account.

## Test fixtures

Create these before testing:

| Item | Value |
| --- | --- |
| Arenas | Dohyo 1, Dohyo 2 (already seeded) |
| Teams | Team A, Team B, Team C, Team D |
| Profiles | one admin, one organizer, jury-1 on Dohyo 1, jury-2 on Dohyo 2, participant of Team A |
| Match M1 | Team A vs Team B, Dohyo 1, `in_progress` |
| Match M2 | Team C vs Team D, Dohyo 1, `finished` |
| Match M3 | Team A vs Team C, Dohyo 2, `in_progress` |
| Match M4 | Team B vs Team D, Dohyo 1, `scheduled` |
| Warning W1 | on M1, issued by jury-1 |
| Warning W2 | on M3, issued by jury-2 |

## How to simulate a role

In the SQL editor, wrap the test in a transaction and set the role and JWT
claims. Replace the UUID with the profile id of the account you are testing.

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<profile-uuid>"}';

-- Example: this query is now evaluated as that user.
select auth.uid();
select count(*) from public.warnings;

rollback;
```

For the big screen:

```sql
begin;
set local role anon;
select count(*) from public.matches;
select count(*) from public.warnings;  -- expect permission denied
rollback;
```

Expected failure styles:

- `42501 permission denied` — the role has no table privilege at all.
- `new row violates row-level security policy` — insert was refused by a policy.
- `0 rows` affected/returned — RLS filtered the rows out.
- Guard-trigger errors — e.g. “Organizers may only change the match status.”

## Permission matrix

`R` = read, `W` = write, `—` = no access. “Own” means self or the user’s own
warning. Admin writes exclude deleting matches, raw results, and the audit log.

| Table | anon | participant | jury | organizer | admin |
| --- | --- | --- | --- | --- | --- |
| `arenas` | R | R | R | R | RW |
| `phases` | R | R | R | R | RW |
| `groups` | R | R | R | R | RW |
| `group_members` | R | R | R | R | RW |
| `teams` | R | R | R | R + status update | RW |
| `matches` | R | R | R | R + status update | RW |
| `match_rounds` | R | R | R + own-arena/in-progress write | R | RW |
| `mini_game_scores` | R | R | R + own-arena/in-progress write | R | RW |
| `warnings` | — | — | R + own-arena/in-progress write | R | RW |
| `profiles` | — | self | self | R | RW |
| `audit_log` | — | — | — | — | R |
| `team_credentials` | — | — | — | — | RW |

## Anonymous / big screen

**Must succeed**

- [ ] Read `arenas`, `phases`, `groups`, `group_members`.
- [ ] Read `teams`, `matches`, `match_rounds`, `mini_game_scores`.

**Must fail**

- [ ] Read `warnings` (permission denied).
- [ ] Read `profiles`, `audit_log`, `team_credentials`.
- [ ] Insert, update, or delete any row in any table.

## Participant (Team A)

**Must succeed**

- [ ] Read `matches`, `teams`, `groups`, `group_members`, `arenas`, `phases`.
- [ ] Read `match_rounds` and `mini_game_scores` (needed to compute standings).
- [ ] Read the participant’s own profile.

**Must fail**

- [ ] Read `warnings` (expect 0 rows).
- [ ] Read another user’s profile (expect 0 rows).
- [ ] Read `audit_log` (expect 0 rows).
- [ ] Read `team_credentials` (expect 0 rows).
- [ ] Insert, update, or delete a round, mini-game score, or warning.
- [ ] Update `matches`, `teams`, `groups`, `phases`, `arenas`.
- [ ] Update the participant’s own profile.
- [ ] Create or delete any row.

## Jury (jury-1, Dohyo 1)

**Must succeed**

- [ ] Read competition data and `warnings`.
- [ ] Insert a round for M1 (`in_progress`, Dohyo 1).
- [ ] Update that round while M1 is still `in_progress`.
- [ ] Insert a mini-game score for M1.
- [ ] Insert a warning on M1 with `issued_by = jury-1`.
- [ ] Update that warning while M1 is `in_progress`.

**Must fail**

- [ ] Insert or update a round, score, or warning for M3 (Dohyo 2).
- [ ] Insert or update a round, score, or warning for M2 (`finished`, Dohyo 1).
- [ ] Insert or update a round, score, or warning for M4 (`scheduled`, Dohyo 1).
- [ ] Insert a warning on M1 with `issued_by` set to another user.
- [ ] Update another jury member’s warning.
- [ ] Update `matches.status` or `teams.status`.
- [ ] Set `special_outcome`, `special_outcome_team_id`, or awarded points.
- [ ] Create or delete a match or team; delete a round, score, or warning.
- [ ] Call an admin RPC such as `admin_withdraw_team` (expect `ADMIN_ONLY`).
- [ ] Read `audit_log` or `team_credentials` (expect 0 rows).

## Organizer

**Must succeed**

- [ ] Read every competition table, including `warnings`.
- [ ] Read `profiles`.
- [ ] Move a non-knockout match status `scheduled → called → in_progress → finished`.
      (A knockout or playoff match cannot finish without a winner.)
- [ ] Set a team status to `present`, `inspected`, `failed_inspection`, or `absent`.

**Must fail**

- [ ] Change `team_a_id`, `team_b_id`, `arena_id`, `round_format`, `stage`,
      `group_id`, or `match_order`.
- [ ] Set `special_outcome`, `special_outcome_team_id`, `awarded_points_a`, or
      `awarded_points_b`.
- [ ] Set a team status to `withdrawn` or `disqualified`.
- [ ] Change a team name or level.
- [ ] Insert, update, or delete a round, mini-game score, or warning.
- [ ] Insert or delete a match.
- [ ] Insert or delete a team, group, phase, or arena.
- [ ] Write `profiles` or `team_credentials`.
- [ ] Call an admin RPC such as `admin_withdraw_team` (expect `ADMIN_ONLY`).
- [ ] Read `audit_log` or `team_credentials` (expect 0 rows).

## Admin

**Must succeed**

- [ ] Read competition data, warnings, profiles, audit log, and credentials.
- [ ] Create, edit, and delete a match with no results.
- [ ] Set special outcomes and awarded points.
- [ ] Withdraw or disqualify a team.
- [ ] Create, edit, and delete a team with no matches, a profile, or a team credential.
- [ ] Write results for a match in any status.
- [ ] See audit rows written by the team, match-pairing, and result triggers.
- [ ] Create, edit, and delete a match and confirm each change is audited.
- [ ] Lock Phase 1: assign levels 1–3 to top 15 teams; block if unresolved tie touches cutoff.
- [ ] Preview group draw: randomly assign one team of each level to groups A–E.
- [ ] Lock group draw: create 5 groups × 3 teams; audit log records the draw.
- [ ] Create 15 group matches (round-robin within each group of 3).
- [ ] Set arena and order for group matches; warn on back-to-back scheduling for a team.
- [ ] Clear group draw (only before results exist).

**Must fail**

- [ ] Insert, update, or delete `audit_log` directly.
- [ ] Execute `public.write_audit_entry(...)` directly.
- [ ] Delete a match that already has rounds, scores, or warnings (foreign key refuses).
- [ ] Delete a round, mini-game score, or warning (no delete policy or grant).
- [ ] Delete a team that still has matches (foreign key refuses; withdraw instead).
- [ ] Lock Phase 1 when an unresolved tie touches the top-15 cutoff.
- [ ] Lock group draw with duplicate teams, wrong levels, or missing groups.
- [ ] Create group matches before locking the draw.
- [ ] Clear group draw after results are recorded.

## Notes

- Organizer “read everything” covers competition data, warnings, and profiles.
  Audit log and team credentials remain admin-only.
- The big screen reads only competition data. It has no access to warnings,
  profiles, accounts, or audit entries.
- Jury writes close when the match leaves `in_progress`. Admins can still correct
  results afterwards.
- Participants do not read warnings. If the participant match view must show
  them, add a policy scoped to the participant’s own team’s matches.
- Organizers can finish a non-knockout match without a winner. A knockout or
  playoff match still needs a winner or a special outcome, which only an admin
  can set.
- Raw results and warnings are corrected by update, never deleted through the
  API.
