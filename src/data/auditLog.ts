import { supabase } from './supabase'

export type AuditEntry = {
  id: number
  actorLabel: string
  action: string
  entityType: string
  entityId: string
  createdAt: string
}

const actionLabels: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  withdraw: 'Withdrew',
  disqualify: 'Disqualified',
  pin_reset: 'Reset PIN',
  slot_changed: 'Changed',
  bracket_locked: 'Locked',
}

export function auditActionLabel(action: string): string {
  return actionLabels[action] ?? action
}

const entityLabels: Record<string, string> = {
  team: 'team',
  account: 'login',
  match: 'match pairing',
  round: 'round',
  mini_game_score: 'mini-game score',
  warning: 'warning',
  special_outcome: 'match result',
  knockout_slot: 'knockout slot',
  knockout_bracket: 'knockout bracket',
}

export function auditEntityLabel(entityType: string): string {
  return entityLabels[entityType] ?? entityType.replace(/_/g, ' ')
}

/** A short, grammatical phrase for one audit row. */
export function auditEntrySummary(action: string, entityType: string): string {
  if (action === 'pin_reset') return 'Reset a PIN'
  const entity = auditEntityLabel(entityType)
  if (entityType === 'team' && action === 'withdraw') return 'Withdrew a team'
  if (entityType === 'team' && action === 'disqualify') {
    return 'Disqualified a team'
  }
  return `${auditActionLabel(action)} ${entity}`
}

/** Recent audit entries. RLS lets only admins read this table. */
export async function fetchRecentAudit(limit = 25): Promise<AuditEntry[]> {
  const { data, error } = await supabase
    .from('audit_log')
    .select('id, actor_label, action, entity_type, entity_id, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id as number,
    actorLabel: row.actor_label as string,
    action: row.action as string,
    entityType: row.entity_type as string,
    entityId: row.entity_id as string,
    createdAt: row.created_at as string,
  }))
}
