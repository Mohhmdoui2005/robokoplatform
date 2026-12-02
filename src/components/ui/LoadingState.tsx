type LoadingStateProps = {
  label?: string
  className?: string
}

export function LoadingState({
  label = 'Loading…',
  className = '',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex min-h-24 items-center justify-center gap-3 text-ink-600 ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className="h-5 w-5 animate-spin rounded-full border-2 border-ink-900/15 border-t-brand-600 motion-reduce:animate-none"
      />
      <span className="text-sm font-medium">{label}</span>
    </div>
  )
}
