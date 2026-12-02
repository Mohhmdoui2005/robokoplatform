import type { ReactNode } from 'react'

type CardProps = {
  eyebrow?: ReactNode
  title?: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  className?: string
}

/**
 * One containment layer. Cards never nest inside cards — use hairline dividers
 * and a surface shift inside the body instead.
 */
export function Card({
  eyebrow,
  title,
  description,
  children,
  footer,
  className = '',
}: CardProps) {
  return (
    <div
      className={`rounded-xl border border-cream-300 bg-cream-50 shadow-[var(--shadow-card)] ${className}`.trim()}
    >
      {(eyebrow || title || description) && (
        <div className="border-b border-cream-200 px-4 py-4 sm:px-5">
          {eyebrow && (
            <p className="text-xs font-semibold tracking-wide text-ink-500">
              {eyebrow}
            </p>
          )}
          {title && (
            <h2 className="mt-1 font-display text-lg leading-snug text-ink-900">
              {title}
            </h2>
          )}
          {description && (
            <p className="mt-1 text-sm leading-relaxed text-ink-600">
              {description}
            </p>
          )}
        </div>
      )}
      {children && <div className="px-4 py-4 sm:px-5">{children}</div>}
      {footer && (
        <div className="border-t border-cream-200 px-4 py-3 sm:px-5">
          {footer}
        </div>
      )}
    </div>
  )
}
