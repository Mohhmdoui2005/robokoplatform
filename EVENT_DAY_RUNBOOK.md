# Roboko Platform — Event Day Runbook
*IEEE ENP SB Sumo Robotics Competition*  
*Version 1.0 — Keep this page printed & on the organiser table*

---

## ✅ Pre-Event Checklist (T-60 min → T-0)

| Time | Action | Owner | Done? |
|------|--------|-------|-------|
| T-60 | **Accounts created** — 6 jury logins (one per dohyo), 1 admin, 1 organiser, 48 team badges (loginCode + 6-digit PIN) printed & sealed | Admin | ☐ |
| T-45 | **Schedule imported** — Phase 1 (168 matches), Groups A–E, Knockout bracket locked | Admin | ☐ |
| T-30 | **Jury devices tested** — each jury logs in, opens `/jury/matches/:id`, submits a dummy round, verifies “LIVE” badge | Organiser + Juries | ☐ |
| T-15 | **Big screens verified** — `/screen` loads, shows current + next view, “LIVE” badge green | Organiser | ☐ |
| T-5  | **Network check** — Wi-Fi SSID posted, backup 4G hotspot ready, Supabase status green | Tech Lead | ☐ |
| T-0  | **Go / No-Go** — all green → announce “System Live” | Admin | ☐ |

---

## 🚨 Incident Response Playbooks

### 1. Jury cannot submit a result
| Step | Action |
|------|--------|
| 1 | Ask jury to **refresh** — the `ConnectionStatus` badge must read **LIVE**. If **RECONNECTING…** → wait 15 s. |
| 2 | If still failing → jury switches to **offline mode**: write round/mini-game/warning on paper scoresheet. |
| 3 | Organiser enters the paper data via **Admin → Matches** (any browser, admin login). |
| 4 | After event, cross-check paper vs. digital; flag discrepancies in audit log. |

### 2. Internet fails completely
| Step | Action |
|------|--------|
| 1 | Announce “**Network Issue — Offline Mode**”. |
| 2 | All juries use **paper scoresheets** (pre-printed: match ID, round, outcome, mini-game, warnings). |
| 3 | Big screens freeze on last cached view — that’s expected (Service Worker caches shell only). |
| 4 | When connectivity returns: admin bulk-enters paper data. Realtime clients auto-reconnect (badge → **LIVE**). |
| 5 | If outage > 10 min → consider pausing schedule, extend round times. |

### 3. Wrong round entered
| Step | Action |
|------|--------|
| 1 | Jury **cannot edit** past rounds (RLS guard). |
| 2 | Jury calls organiser → organiser calls **admin**. |
| 3 | Admin opens **Admin → Matches → [match] → Audit Log**, finds the bad round, clicks **“Revert”** (soft-delete). |
| 4 | Jury re-enters correct round. |
| 5 | If match already **finished** → admin must **unlock** via DB (run `UPDATE matches SET status='in_progress' WHERE id=…`), then jury corrects, admin re-sets to finished. |

### 4. Database unreachable (Supabase down)
| Step | Action |
|------|--------|
| 1 | Check <https://status.supabase.com> — if red, **declare “DB Outage”**. |
| 2 | Switch to **full paper mode** (see §2). |
| 3 | Assign one organiser per dohyo to collect scoresheets every 2 matches. |
| 4 | When DB recovers → admin enters backlog. Audit log timestamps will show actual entry time; add note “entered post-outage”. |

### 5. Team no-show
| Step | Action |
|------|--------|
| 1 | Organiser confirms team absent at check-in & dohyo. |
| 2 | In **Admin → Matches**, open the match → set **Special Outcome = No-show**, pick the **present team** as winner. |
| 3 | System awards 3 pts to present team, 0 to absent. Match locks to **Finished**. |
| 4 | Update team status to **absent** in **Admin → Teams** (prevents future pairing). |

### 6. Unresolved tie at a cutoff (15th/16th or runners-up)
| Step | Action |
|------|--------|
| 1 | Admin opens **Admin → Standings** — tied teams highlighted. |
| 2 | Tie-break order (per rules): 1) mini-game total, 2) fewest warnings, 3) head-to-head, 4) **coin toss**. |
| 3 | If coin toss → organiser performs it on camera, records video. |
| 4 | Admin manually sets the advancing team in **Group Members** or **Knockout Slots**. |
| 5 | Log decision in **Audit Log** (free-text note). |

### 7. Team disqualified after inspection
| Step | Action |
|------|--------|
| 1 | Inspector marks team **failed_inspection** in **Admin → Teams**. |
| 2 | If DQ **before Phase 1** → admin deletes team (soft: status = `disqualified`), schedule auto-repairs. |
| 3 | If DQ **mid-Phase 1** → admin sets all remaining matches vs. that team to **Both-lose** (0 pts each). |
| 4 | If DQ **post-Phase 1** → team removed from group/knockout; next runner-up promotes. |
| 5 | Notify team captain immediately; note in audit log. |

### 8. Rule change mid-event (mini-game / add-on rules are β)
| Step | Action |
|------|--------|
| 1 | **Only admin** may change rules. |
| 2 | Announce change **before next match block**; display on big screen banner. |
| 3 | Admin updates rule doc (Git / Notion) & pins version tag. |
| 4 | Juries informed via group chat + verbal at dohyo. |
| 5 | Past matches **stand as played** — no retroactive recalculation. |
| 6 | Log rule-change commit hash + timestamp in audit log. |

---

## 🧊 Freezing the App at Phase End

| Phase | Freeze Action | Who |
|-------|---------------|-----|
| **Phase 1 → Groups** | Admin clicks **“Lock Phase 1”** (Admin → Phases) → standings final, groups drawn, no more Phase 1 edits. | Admin |
| **Groups → Knockout** | Admin clicks **“Lock Groups”** → group standings final, top 8 auto-placed in knockout slots (editable until bracket lock). | Admin |
| **Knockout → Done** | Admin clicks **“Lock Knockout”** → quarter-finals created, bracket immutable. | Admin |

> **All freeze buttons are irreversible.** Confirm twice.

---

## 📤 Exporting Final Results

1. **Admin → Reports → Export All** → downloads `results-<timestamp>.xlsx` with sheets:
   - `Teams` (final status, level)
   - `Phase1_Standings`
   - `Group_Standings` (per group)
   - `Knockout_Bracket` (QF/SF/F with scores)
   - `Audit_Log` (full trail)
2. **Backup** → also click **“Export JSON”** for archive.
3. Hand `.xlsx` to head referee for sign-off.
4. Archive both files in competition Google Drive / USB.

---

## 📞 Escalation Contacts

| Role | Name | Phone | Channel |
|------|------|-------|---------|
| **Admin (DB/Code)** |  |  | Signal/Call |
| **Organiser (Floor)** |  |  | Radio Ch 1 |
| **Head Referee** |  |  | Radio Ch 2 |
| **Venue IT (Wi-Fi)** |  |  | Radio Ch 3 |
| **Supabase Support** | — | — | <https://supabase.com/support> |

---

## 🎯 Golden Rules

1. **Paper first** — if in doubt, write it down.
2. **Admin only** for destructive actions (revert, unlock, DQ, freeze).
3. **Audit everything** — every manual override gets a note.
4. **Communicate** — announce mode changes (Live / Offline / Frozen) on PA + big screen.
5. **Have fun** — the robots do the fighting; we just keep score.

---

*End of Runbook — Print double-sided A4, laminate if possible.*