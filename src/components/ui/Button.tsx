import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'gold'
  | 'danger'
export type ButtonSize = 'sm' | 'md'

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-semibold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-50'

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 py-1.5 text-xs',
  md: 'min-h-11 px-5 py-2.5 text-sm',
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 text-cream-50 shadow-sm hover:bg-brand-700 active:bg-brand-800',
  secondary:
    'border-2 border-brand-600 bg-cream-50 text-brand-700 hover:bg-brand-100',
  ghost: 'text-ink-700 hover:bg-ink-900/5',
  gold: 'bg-gold-400 text-ink-900 shadow-sm hover:bg-gold-300',
  // Destructive actions stay in the wine family — one red in the whole app.
  danger: 'bg-brand-800 text-cream-50 shadow-sm hover:bg-brand-900',
}

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  className = '',
  size: ButtonSize = 'md',
) {
  return `${base} ${sizes[size]} ${variants[variant]} ${className}`.trim()
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, className, size)}
      {...props}
    />
  )
}

type ButtonLinkProps = {
  to: string
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
  children: ReactNode
}

export function ButtonLink({
  to,
  variant = 'primary',
  size = 'md',
  className = '',
  children,
}: ButtonLinkProps) {
  return (
    <Link to={to} className={buttonClasses(variant, className, size)}>
      {children}
    </Link>
  )
}
