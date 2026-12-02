# Roboko — SPEC.md

Web platform for the sumo robotics competition of IEEE ENP SB, 2026 edition.

This document records the brief as given. It adds no features beyond what is written here.

---

## 1. Event

- About 48 teams. The number is not fixed: the admin can add and remove teams.
- 6 arenas, called dohyos, running at the same time.
- All users are on mobile data, so the app must be lightweight.

## 2. Interface language

- English only for now.

## 3. Roles

| Role | Permissions |
| --- | --- |
| Admin | Full control, including adding and removing teams and accounts. |
| Organizer | Check-in, technical inspection status, calls matches. Cannot edit results. |
| Jury | Enters rounds, mini-game scores, and warnings only for their assigned arena. |
| Participant | One login per team, read-only. |
| Public big-screen page | No login. |

## 4. Match structure

- A round lasts up to 90 seconds.
- Phase 1 and group matches have 3 rounds.
- Knockout quarter-finals and semi-finals have 3 rounds.
- The final has 5 rounds.
- A round outcome is **win A**, **win B**, or **draw**, with an optional reason such as push-out, forfeit, malfunction, timeout, mutual agreement, or no movement.
- The match winner is the team that wins more rounds.
- A match ends early once one team has won the majority of rounds, so a 2-0 match has no third round.
- Drawn rounds count for nobody.

## 5. Mini-game

- Every match includes a 30-second mini-game, scored in points per team.
- Negative scores are possible.
- The jury enters each team's final mini-game total.
- The app does not hardcode mini-game scoring rules, because they are in beta and may change.

## 6. Special outcomes

### No-show

- The opponent wins 3 points.
- The absent team gets 0.
- Both teams get 0 mini-game points.

### Both-lose

- Neither robot moves in all rounds of the match (3 or 5 rounds, depending on the match).
- 0 points each.
- Not allowed in knockout matches.

### Disqualification

- Admin only.
- The admin specifies the consequence for each case (for example points and mini-game points); the app records it.

## 7. Points and warnings

### Points

| Result | Points |
| --- | --- |
| Win | 3 |
| Draw | 1 |
| Loss | 0 |

### Warnings

- Warnings are recorded per team per match, with a reason.
- Reasons:
  - damaged the dohyo
  - exceeded 1-minute preparation
  - early start
  - other, at the jury's discretion

## 8. Tiebreakers

In order:

1. Total points
2. Total mini-game points
3. Fewer warnings

If still tied, the app marks an **unresolved tie** for the admin and never decides it automatically.

The admin can create a playoff match between the tied teams. A playoff match cannot end in a draw, and its result orders only those teams.

## 9. Phases and standings

- Each phase's standings are computed only from that phase's matches.

## 10. Phase 1

- Each team plays 3 matches against 3 different opponents.
- Matches are created manually by the admin or imported from CSV.
- The top 15 teams qualify.
- If the team count makes this impossible (for example an odd number), the app warns the admin.

## 11. Levels

| Rank | Level | Name |
| --- | --- | --- |
| 1–5 | Level 1 | Shogun |
| 6–10 | Level 2 | Samurai |
| 11–15 | Level 3 | Ashigaru |

## 12. Group phase

- 5 groups (A–E) of 3 teams.
- Groups are formed by a random draw that puts exactly one team of each level in each group.
- Each team plays the other two teams once.
- 15 group matches in total.

## 13. Knockout

- The 5 group winners plus the 3 best runners-up make 8 teams.
- The 3 best runners-up are ranked by points, then tiebreakers.
- The 8 teams play quarter-finals, semi-finals, and a final.
- The admin pairs the teams manually.
- If the rounds are tied, the mini-game decides.
- If the mini-game is also tied, a sudden-death extra round is played, repeated until there is a winner.
- A knockout match can never finish undecided.
- Both-lose is not allowed in a knockout match.

## 14. Match status flow

```
scheduled → called → in progress → finished
```

## 15. Hard rules

- Match winners and standings are always computed from raw rounds, mini-game scores, warnings, and special outcomes, and are never stored as totals.
- Every creation or edit of a round, mini-game score, warning, or special outcome is recorded in an audit log: who, when, old value, new value.
- Only jury and admin can write results.

## 16. Stack (do not deviate)

- React
- TypeScript
- Vite
- Tailwind
- Installable PWA
- Supabase
- Cloudflare Pages

## 17. Working rules

- Explain the plan before coding.
- Work one step at a time.
- Never delete data or files without asking.
- Never change the stack.

---

## Appendix: Decisions on points that were unclear

These were resolved with the requester before this document was written:

1. **Interface language** — English only for now.
2. **Disqualification** — admin specifies the consequence per case; the app records it.
3. **Both-lose in knockout** — not allowed.
4. **Both-lose wording** — applies to all rounds of the match, 3 or 5.
