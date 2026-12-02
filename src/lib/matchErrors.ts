function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message
  }
  return ''
}

export function describeMatchError(
  error: unknown,
  action: 'save' | 'delete' = 'save',
): string {
  const message = errorMessage(error)

  if (/row-level security|permission denied/i.test(message)) {
    return 'Only admins can change Phase 1 matches.'
  }

  if (/violates foreign key constraint/i.test(message)) {
    return action === 'delete'
      ? 'This match already has results and cannot be deleted.'
      : 'A team or arena no longer exists. Reload the page and try again.'
  }

  if (/matches_teams_differ/i.test(message)) {
    return 'Team A and Team B must be different teams.'
  }

  if (/matches_match_order_non_negative/i.test(message)) {
    return 'Order must be a whole number 0 or greater.'
  }

  if (/matches_group_fk|group-phase|group phase/i.test(message)) {
    return 'This match would break the Phase 1 rules. Reload and try again.'
  }

  return message || 'Something went wrong. Try again.'
}
