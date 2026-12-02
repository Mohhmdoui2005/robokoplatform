import { Link, NavLink } from 'react-router-dom'
import type { NavItem } from './RoleShell'

type TopBarProps = {
  roleLabel: string
  nav: NavItem[]
  displayName?: string | null
  onSignOut?: () => void
}

export function TopBar({
  roleLabel,
  nav,
  displayName,
  onSignOut,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b-2 border-gold-400 bg-brand-600 text-cream-50 shadow-sm">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-6 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/screen"
            className="inline-flex min-h-11 items-center gap-2 rounded-md focus-visible:outline-gold-300"
          >
            <span
              aria-hidden="true"
              className="h-3 w-3 shrink-0 rotate-45 bg-gold-400"
            />
            <span className="font-display text-xl uppercase tracking-wide">
              Roboko
            </span>
          </Link>
          <span className="text-xs font-medium tracking-wide text-gold-300 sm:hidden">
            {roleLabel}
          </span>
        </div>

        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          {/* One scrolling row on phones; wraps only once there is room. */}
          <nav
            aria-label="Main"
            className="-mx-1 flex w-full min-w-0 gap-1 overflow-x-auto px-1 pb-1 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
          >
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline-gold-300 ${
                    isActive
                      ? 'bg-cream-50 text-brand-800'
                      : 'text-cream-100 hover:bg-cream-50/10'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-3 sm:ml-auto">
            {displayName && (
              <span className="hidden max-w-40 truncate text-xs font-semibold text-cream-100 sm:block">
                {displayName}
              </span>
            )}
            <span className="hidden text-xs font-medium tracking-wide text-gold-300 sm:block">
              {roleLabel}
            </span>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-md border border-cream-50/30 px-3 text-sm font-semibold text-cream-50 transition-colors hover:bg-cream-50/10"
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
