# Database Seeding & Load Test Script

## Prerequisites

You need a **Supabase Service Role Key** (not the anon key) to run this script, as it bypasses RLS for seeding operations.

### Get the Service Role Key:
1. Go to [Supabase Dashboard](https://supabase.com/dashboard)
2. Select your project
3. Go to **Settings → API**
4. Copy the **`service_role`** key (NOT the `anon` key)

## Environment Setup

Create a `.env.test` file or set these environment variables:

```bash
# Required
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9... (your service_role key)

# Optional - only if you want to force run against production
FORCE_PRODUCTION=true
```

## Running the Script

```bash
# Using the .env.test file
cd scripts
SUPABASE_URL=https://fkykgdrvdnygbigdotky.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key_here \
FORCE_PRODUCTION=true \
node seed-and-load-test.mjs
```

## What the Script Does

### 1. Safe Reset
- Checks existing data counts
- Refuses to run on production unless `FORCE_PRODUCTION=true`
- Clears all competition tables in correct FK order

### 2. Seed Reference Data
- 6 arenas (Dohyo 1-6)
- 3 phases (phase_1, group, knockout)

### 3. Create 48 Teams
- Generated names: "Titan Robotics 1", "Apex Engineering 1", etc.
- Status: `present`

### 4. Phase 1 Schedule
- 48 teams → 6 groups of 8
- Round-robin within each group = 28 matches × 6 = **168 matches**
- Distributed across 6 arenas

### 5. 6 Jury Profiles
- One per arena
- Simulates 6 juries working in parallel

### 6. Phase 1 Results Simulation
- Realistic timing (50-200ms per match)
- Round outcomes (win_a, win_b, draw with reasons)
- Mini-game scores (some negative: -3 to 10)
- Random warnings (10% chance)
- 6 juries process matches in parallel by arena

### 7. Special Scenarios
| Scenario | Implementation |
|----------|----------------|
| **No-show** | Match 0: Team B no-show, Team A gets 3 pts |
| **Both-lose** | Match 1: Both teams get 0 pts |
| **Tie at 15th/16th** | Two teams with identical points, mini-game, warnings |
| **Group draw** | 5 groups (A-E), 3 teams each (one per level) |
| **Tied runners-up** | Adjusted mini-game scores for tie at cutoff |
| **Full knockout** | QF → SF → F with 5-round final |

### 8. Group Phase
- Top 15 teams from Phase 1 (3 per group × 5 groups)
- Levels assigned: 1, 2, 3 per group
- Round-robin within groups (3 matches per group = 15 total)

### 9. Knockout Bracket
- Creates bracket via `admin_create_knockout_bracket()`
- Places 8 quarter-finalists via `admin_set_knockout_slot()`
- Locks bracket via `admin_lock_knockout_bracket()` (creates QF matches)
- Simulates all rounds with no draws

### 10. Load Test: 150 Simulated Realtime Clients
| Client Type | Count | Purpose |
|-------------|-------|---------|
| Participants | 48 | One per team |
| Juries | 6 | One per arena |
| Organizers | 6 | Dashboard viewers |
| Big Screens | 90 | Public displays |
| **Total** | **150** | |

**Test Process:**
1. Opens 150 Supabase Realtime channels
2. Subscribes to `postgres_changes` on `matches` table
3. Triggers 10 realtime events (mini-game score updates)
4. Measures: connection success rate, message delivery, latency

**Metrics Reported:**
- Connections opened/failed
- Messages received/delayed/lost
- Average/max latency
- Supabase free tier usage (% of 200 connection limit)

## Expected Output

```
🔄 SAFE RESET: Checking if we can proceed...
✅ Database cleared

🏟️  Seeding arenas...
✅ Created 6 arenas

🤖 Seeding 48 teams...
✅ Created 48 teams

⚔️  Creating Phase 1 schedule...
✅ Created 168 Phase 1 matches

👨‍⚖️  Creating 6 jury profiles...
✅ Created 6 jury profiles

🎯 Simulating Phase 1 results...
✅ Phase 1 complete: 504 rounds, 336 mini-games, 17 warnings

🎭 Creating special scenarios...
   📋 No-show: Team abc123... vs Team def456...
   ⚔️  Both-lose: Team ghi789... vs Team jkl012...

📊 Creating Groups A-E...
✅ Created 5 groups with 3 teams each

🏆 Creating group matches...
✅ Created 15 group matches

🎯 Simulating group results...
✅ Group phase complete

🥊 Creating knockout bracket...
✅ Knockout bracket created and locked

🎯 Simulating knockout results...
   Quarter-final QF1: Winner = abc123...
   Quarter-final QF2: Winner = def456...
   Semi-final SF1: Winner = abc123...
   Final F: Winner = abc123...
✅ Knockout complete. Champion: abc123...

🚀 STARTING LOAD TEST: 150 simulated realtime clients...
   Opening 150 connections...
   ✅ 150/150 connections established
   Triggering realtime events...

📊 LOAD TEST RESULTS (45s):
   Connections: 150 opened, 0 failed
   Messages received: 1500
   Messages delayed (>1s): 2
   Avg latency: 142ms
   Max latency: 890ms
   Supabase free tier limit: 200 concurrent connections
   Usage: 150/200 (75%)
```

## Troubleshooting

| Error | Solution |
|-------|----------|
| `permission denied for table X` | You're using the anon key. Set `SUPABASE_SERVICE_ROLE_KEY` |
| `relation "teams" does not exist` | Run migrations first: `supabase db push` |
| `duplicate key value violates unique constraint` | Run safe reset first (script does this automatically) |
| `JWT expired` | Service role key doesn't expire. Check for typos |
| `Connection timeout` | Check network/firewall. Increase timeout in script |

## Supabase Free Tier Limits

| Resource | Limit | Script Usage |
|----------|-------|--------------|
| Realtime connections | 200 concurrent | 150 (75%) |
| Database size | 500 MB | ~10 MB |
| API requests | Unlimited | ~5,000 |

The script stays well within free tier limits.