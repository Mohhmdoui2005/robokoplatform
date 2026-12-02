import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'red' | 'gold' | 'ink' | 'softRed'
export type BadgeSize = 'sm' | 'md'

const tones: Record<BadgeTone, string> = {
  neutral: 'border-ink-400/60 bg-cream-50 text-ink-700',
  red: 'border-brand-600 bg-brand-600 text-cream-50',
  gold: 'border-gold-500 bg-gold-100 text-gold-700',
  ink: 'border-ink-900 bg-ink-900 text-cream-50',
  softRed: 'border-brand-600/40 bg-brand-100 text-brand-800',
}

const sizes: Record<BadgeSize, string> = {
  sm: 'min-h-6 px-2 py-0.5 text-[0.65rem]',
  md: 'min-h-7 px-2.5 py-0.5 text-xs',
}

type BadgeProps = {
  tone?: BadgeTone
  size?: BadgeSize
  className?: string
  children: ReactNode
}

export function Badge({
  tone = 'neutral',
  size = 'md',
  className = '',
  children,
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-bold uppercase tracking-wide ${sizes[size]} ${tones[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  )
}
