import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: string
  description?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}

/**
 * The role lives in the top bar; repeating it here as an eyebrow only added a
 * third label for the same fact. Header starts at the title.
 */
export function PageHeader({
  title,
  description,
  subtitle,
  actions,
}: PageHeaderProps) {
  return (
    <header className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-3xl uppercase leading-tight tracking-normal text-ink-900 sm:text-4xl">
            {title}
          </h1>
        </div>
        {actions && <div className="shrink-0 pt-1">{actions}</div>}
      </div>
      {subtitle && (
        <div className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-600 sm:text-base">
          {subtitle}
        </div>
      )}
      {description && (
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-600 sm:text-base">
          {description}
        </p>
      )}
    </header>
  )
}
