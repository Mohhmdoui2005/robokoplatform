import type { ValidationIssue } from '../../lib/phase1Validation'

export function MatchIssueList({
  errors = [],
  warnings = [],
}: {
  errors?: ValidationIssue[]
  warnings?: ValidationIssue[]
}) {
  if (errors.length === 0 && warnings.length === 0) return null

  return (
    <div className="space-y-2">
      {errors.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm text-brand-800"
        >
          <p className="font-semibold">
            {errors.length} error{errors.length === 1 ? '' : 's'} block saving
          </p>
          <ul className="mt-1 space-y-1">
            {errors.map((item) => (
              <li key={item.message}>{item.message}</li>
            ))}
          </ul>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-lg border border-gold-500/60 bg-gold-100 px-3 py-2 text-sm text-ink-800">
          <p className="font-semibold">
            {warnings.length} warning{warnings.length === 1 ? '' : 's'} — saving
            is still allowed
          </p>
          <ul className="mt-1 space-y-1">
            {warnings.map((item) => (
              <li key={item.message}>{item.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
