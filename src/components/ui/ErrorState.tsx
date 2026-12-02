import { Button } from './Button'

type ErrorStateProps = {
  title?: string
  message?: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'The data could not be loaded. Check the connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  className = '',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`rounded-xl border border-brand-600/40 bg-brand-100/60 px-4 py-6 text-center sm:px-6 ${className}`.trim()}
    >
      <p className="font-display text-lg uppercase tracking-tight text-brand-800">
        {title}
      </p>
      <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-ink-700">
        {message}
      </p>
      {onRetry && (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  )
}
