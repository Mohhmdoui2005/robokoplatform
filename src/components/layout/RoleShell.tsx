import { Outlet } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { TopBar } from './TopBar'

export type NavItem = {
  to: string
  label: string
  end?: boolean
}

type RoleShellProps = {
  title: string
  nav: NavItem[]
}

export function RoleShell({ title, nav }: RoleShellProps) {
  const { state, signOut } = useAuth()
  const displayName =
    state.status === 'signed_in' ? state.profile.displayName : null

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-cream-50 focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-brand-700"
      >
        Skip to content
      </a>
      <TopBar
        roleLabel={title}
        nav={nav}
        displayName={displayName}
        onSignOut={() => void signOut()}
      />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:py-10">
        <Outlet />
      </main>
    </div>
  )
}
