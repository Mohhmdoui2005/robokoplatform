# Roboko

Web platform for the sumo robotics competition of IEEE ENP SB, 2026 edition.

This repository contains the routing by role, the branded UI, the Supabase
schema with row-level security, badge-based sign-in, admin team/login
management, Phase 1 match scheduling, computed standings, the group phase
(level assignment, random draw, and group matches), and the knockout bracket
(manual quarter-final slots, locking, and automatic advancement). Results and
the installable PWA are added in later steps. See [SPEC.md](./SPEC.md) for the
full specification.

## Stack

- React
- TypeScript
- Vite
- Tailwind CSS
- Supabase
- Cloudflare Pages (deployment)

## Prerequisites

- Node.js 20 or newer
- npm

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local environment file and fill in your Supabase project values:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   `.env` is gitignored. Never commit real keys.

3. Start the dev server:

   ```bash
   npm run dev
   ```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the standings, group-draw, qualification, and knockout tests |

## Environment variables

| Variable | Description |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon (public) key |

Only the anon key belongs in the client. Never put the service role key in this
app.

## Routes

| Path | Access |
| --- | --- |
| `/` | Redirects to `/screen` |
| `/login` | Public |
| `/screen` | Public big-screen page, no login |
| `/admin`, `/admin/teams`, `/admin/accounts`, `/admin/matches`, `/admin/standings`, `/admin/groups`, `/admin/knockout` | Admin |
| `/organizer`, `/organizer/check-in`, `/organizer/inspection`, `/organizer/matches` | Organizer |
| `/jury`, `/jury/matches/:matchId` | Jury |
| `/participant`, `/participant/matches`, `/participant/standings` | Participant |

## Authentication

There is one Supabase Auth user per account, and exactly one role per user,
stored in `public.profiles.role`.

| Role | Signs in with | Lands on |
| --- | --- | --- |
| Admin | Real email + password | `/admin` |
| Organizer | Badge code + 6-digit PIN | `/organizer` |
| Jury | Badge code + 6-digit PIN | `/jury` (one assigned Dohyo) |
| Participant | Badge code + 6-digit PIN | `/participant` |

The sign-in form takes one identifier: anything containing `@` is treated as an
email and asks for a password, anything else as a badge code and asks for the
6-digit PIN. The role in `public.profiles.role` decides the landing area; the
route guard sends a signed-in user back to their own area if they open another.

Badge accounts do not have a real inbox. Their code is mapped to a synthetic
address on the reserved domain `badge.roboko.invalid`, for example
`shogun-01` → `shogun-01@badge.roboko.invalid`, and the PIN is the password.
Nothing is ever sent to that address. A signed-in user with no profile row is
signed back out with a message.

### Creating accounts

Sign-ups are closed. Team logins are created from **Admin → Teams** or
**Admin → Accounts**; admin, organizer, and jury logins are still created in the
Supabase dashboard.

In the app:

- **Add team** creates the team and its login together. The code is generated
  from the team name and the PIN is a random 6 digits, both shown once and
  printable.
- **Import CSV** creates several teams and logins from a file with a `name`
  column and an optional `code` column.
- **Admin → Accounts** creates any missing logins in bulk, resets a PIN, and
  prints or exports every code and PIN.
- A team with no matches can be deleted; a team with matches is withdrawn
  instead, keeping finished results and recording unplayed matches as no-shows.

These actions run through the `admin-teams` Edge Function; see
[supabase/README.md](./supabase/README.md#admin-function) for deployment.

To create an administrator, organizer, or jury account manually:

1. **Authentication → Users → Add user.**
2. Admin: use the real email. Badge accounts: use `<code>@badge.roboko.invalid`
   (lowercase, letters/digits/hyphens only).
3. Set the password. For badge accounts this is the 6-digit PIN.
4. Enable **Auto Confirm User** so no email confirmation is needed.
5. Insert the matching profile row in the SQL editor:

   ```sql
   -- Admin
   insert into public.profiles (id, role, display_name)
   values ('<auth-user-id>', 'admin', 'Full name');

   -- Jury, assigned to one dohyo
   insert into public.profiles (id, role, display_name, arena_id)
   values ('<auth-user-id>', 'jury', 'Full name',
           (select id from public.arenas where number = 1));

   -- Organizer
   insert into public.profiles (id, role, display_name)
   values ('<auth-user-id>', 'organizer', 'Full name');
   ```

   Team logins are handled by the app and need no manual profile row.

### Badge QR codes

The badge QR is a plain link, so any phone camera can open it:

```
https://<your-app>/login?code=SHOGUN-01
```

The code is filled in and the PIN field is focused; the PIN is still required,
so a photographed badge is not enough to sign in. Print the code on the badge as
well, for a lost or unreadable QR.

### Phase 1 matches

Admins create Phase 1 pairings on **Admin → Matches**, one at a time or from a
CSV file. The app never generates or rearranges pairings.

- A match has Team A, Team B, an arena, and an order. Matches with the same
  order are treated as one time slot.
- Blocking errors: the same team on both sides, an unknown team or arena, and a
  missing or invalid order.
- Warnings, which never block saving: a rematch, a team heading for more or
  fewer than 3 Phase 1 matches, a team appearing twice in one slot, and an odd
  team count.
- The CSV columns are `team_a,team_b,arena,order`. `dohyo` is accepted instead
  of `arena`, and `slot` instead of `order`. Team names must match the Teams
  page; an arena may be written as `Dohyo 1` or `1`.
- The import preview lists every row with its line number and problems. Import
  is disabled only while a row has an error.
- The table under the match list shows each team's Phase 1 match count and how
  many matches it is missing from the target of 3.
- A match that already has rounds, scores, or warnings cannot be deleted;
  withdraw the team instead if results must be kept.

### Standings

Standings are never stored. `src/lib/standings.ts` derives each match from its
raw rounds, mini-game scores, warnings, and special outcome, then applies the
SPEC tiebreakers in order: competition points, mini-game points, fewest warnings.
A tie that survives all three is unresolved; a playoff only orders the tied
teams and adds no points. The top-15 cutoff marks qualification and flags any
unresolved tie that straddles it.

### Group phase

After Phase 1, **Admin → Groups** walks through the transition:

1. **Lock Phase 1.** Ranks 1–5 become level 1 (Shogun), 6–10 level 2 (Samurai),
   and 11–15 level 3 (Ashigaru). Locking is refused while an unresolved tie
   touches the top-15 cutoff, and cannot be repeated once a group draw exists.
2. **Draw groups.** A preview puts one team of each level into groups A–E. The
   draw can be redone as often as needed before locking. Locking validates five
   unique labels, 15 distinct teams, and one team per level per group, saves the
   groups, and audits the draw.
3. **Create the 15 matches.** Each group of three plays a round-robin. Set each
   match's arena and order on the same page; the page warns when a team is
   scheduled in the same or an adjacent slot, but still lets the admin save.

Clearing the draw removes the groups and matches and is refused once any result
exists. Levels stay assigned; clear the draw and re-lock Phase 1 to change them.

### Knockout

**Admin → Knockout** builds the eight-team bracket:

1. **Place the quarter-finalists.** The admin chooses a team for each of the
   eight quarter-final slots. A team can occupy only one slot. Every change is
   recorded in the audit log with the actor, old team, and new team.
2. **Lock the bracket.** All eight slots must hold distinct teams. Locking is
   permanent and creates the four quarter-final matches.
3. **Winners advance automatically.** The semi-finals are the QF1/QF2 and
   QF3/QF4 winners; the final is the two semi-final winners. They are never
   entered by hand.

Quarter-finals and semi-finals use 3 rounds and stop once a team has 2 round
wins. The final uses 5 rounds and stops at 3. If the round wins are tied, the
mini-game decides. If the mini-game is also tied, sudden-death rounds continue
until one team wins. A knockout match can never be finished undecided, and
both-lose is refused.

The pure rules live in `src/lib/knockout.ts`; the admin page only displays and
writes raw data. The database refuses a locked-slot edit and creates the next
round once both source matches are finished.

### Sessions

Supabase refreshes the session in the background. If the refresh fails or an
admin revokes the session, the app clears the cached profile and returns to
`/login` with "Your session ended". Signing out uses local scope, so it does not
end the same account's sessions on other devices.

The route guard only decides where a signed-in user may navigate. The real
limits are the row-level security policies in
`supabase/migrations/20261129100100_rls_policies.sql`: a jury token cannot write
another Dohyo's results, and a participant token cannot write at all.

## Project structure

```
src/
├─ app/            # Router and route guard
├─ components/     # Shared layout and UI components
├─ data/           # Supabase data-access layer (one module per domain)
├─ lib/            # Environment handling
├─ pages/          # One folder per role, plus auth and big-screen
│  ├─ admin/
│  ├─ organizer/
│  ├─ jury/
│  ├─ participant/
│  ├─ big-screen/
│  └─ auth/
└─ types/          # Shared domain types
```

All Supabase access goes through `src/data/`. Page components must not call
Supabase directly.

## Database migrations

The versioned SQL lives in `supabase/migrations/`. See
[supabase/README.md](./supabase/README.md) for the two ways to apply it
(Supabase CLI or dashboard SQL editor) and the current boundaries.

## Working rules

From SPEC.md: explain the plan before coding, work one step at a time, never
delete data or files without asking, and never change the stack.
