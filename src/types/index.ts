export type Role = 'admin' | 'organizer' | 'jury' | 'participant'

export type TeamStatus =
  | 'registered'
  | 'present'
  | 'inspected'
  | 'failed_inspection'
  | 'absent'
  | 'withdrawn'
  | 'disqualified'

export type MatchStatus = 'scheduled' | 'called' | 'in_progress' | 'finished'

export type RoundOutcome = 'win_a' | 'win_b' | 'draw'

export type SpecialOutcomeKind = 'no_show' | 'both_lose' | 'disqualification'

export type WarningReason =
  | 'damaged_dohyo'
  | 'preparation_over_one_minute'
  | 'early_start'
  | 'other'
