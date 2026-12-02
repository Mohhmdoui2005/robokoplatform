import { Suspense, lazy } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { RequireRole } from './RequireRole'
import { AppLoading } from '../components/ui/AppLoading'

// Public pages (always loaded)
import { LoginPage } from '../pages/auth/LoginPage'
import { BigScreenPage } from '../pages/big-screen/BigScreenPage'

// Helper to lazy-load named exports as default
function lazyNamed<P extends React.ComponentType<any>>(
  importFn: () => Promise<{ [K in string]: P }>,
  key: string
) {
  return lazy(() => importFn().then((mod) => ({ default: mod[key] as P })))
}

// Lazy-loaded by role
const AdminLayout = lazyNamed(() => import('../pages/admin/AdminLayout'), 'AdminLayout')
const AdminDashboardPage = lazyNamed(() => import('../pages/admin/DashboardPage'), 'AdminDashboardPage')
const TeamsPage = lazyNamed(() => import('../pages/admin/TeamsPage'), 'TeamsPage')
const AccountsPage = lazyNamed(() => import('../pages/admin/AccountsPage'), 'AccountsPage')
const AdminMatchesPage = lazyNamed(() => import('../pages/admin/MatchesPage'), 'MatchesPage')
const AdminStandingsPage = lazyNamed(() => import('../pages/admin/StandingsPage'), 'StandingsPage')
const GroupsPage = lazyNamed(() => import('../pages/admin/GroupsPage'), 'GroupsPage')
const KnockoutPage = lazyNamed(() => import('../pages/admin/KnockoutPage'), 'KnockoutPage')

const OrganizerLayout = lazyNamed(() => import('../pages/organizer/OrganizerLayout'), 'OrganizerLayout')
const OrganizerDashboardPage = lazyNamed(() => import('../pages/organizer/DashboardPage'), 'OrganizerDashboardPage')
const CheckInPage = lazyNamed(() => import('../pages/organizer/CheckInPage'), 'CheckInPage')
const InspectionPage = lazyNamed(() => import('../pages/organizer/InspectionPage'), 'InspectionPage')
const OrganizerMatchesPage = lazyNamed(() => import('../pages/organizer/MatchesPage'), 'OrganizerMatchesPage')

const JuryLayout = lazyNamed(() => import('../pages/jury/JuryLayout'), 'JuryLayout')
const ArenaPage = lazyNamed(() => import('../pages/jury/ArenaPage'), 'ArenaPage')
const MatchPage = lazyNamed(() => import('../pages/jury/MatchPage'), 'MatchPage')

const ParticipantLayout = lazyNamed(() => import('../pages/participant/ParticipantLayout'), 'ParticipantLayout')
const ParticipantDashboardPage = lazyNamed(() => import('../pages/participant/DashboardPage'), 'ParticipantDashboardPage')
const ParticipantMatchesPage = lazyNamed(() => import('../pages/participant/MatchesPage'), 'MatchesPage')
const ParticipantStandingsPage = lazyNamed(() => import('../pages/participant/StandingsPage'), 'StandingsPage')

/** Wrapper to provide a loading UI while a lazy chunk loads. */
function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<AppLoading />}>{children}</Suspense>
}

export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/screen" replace /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/screen', element: <BigScreenPage /> },
  {
    element: <RequireRole />,
    children: [
      {
        path: '/admin',
        element: <LazyPage><AdminLayout /></LazyPage>,
        children: [
          { index: true, element: <LazyPage><AdminDashboardPage /></LazyPage> },
          { path: 'teams', element: <LazyPage><TeamsPage /></LazyPage> },
          { path: 'accounts', element: <LazyPage><AccountsPage /></LazyPage> },
          { path: 'matches', element: <LazyPage><AdminMatchesPage /></LazyPage> },
          { path: 'standings', element: <LazyPage><AdminStandingsPage /></LazyPage> },
          { path: 'groups', element: <LazyPage><GroupsPage /></LazyPage> },
          { path: 'knockout', element: <LazyPage><KnockoutPage /></LazyPage> },
        ],
      },
      {
        path: '/organizer',
        element: <LazyPage><OrganizerLayout /></LazyPage>,
        children: [
          { index: true, element: <LazyPage><OrganizerDashboardPage /></LazyPage> },
          { path: 'check-in', element: <LazyPage><CheckInPage /></LazyPage> },
          { path: 'inspection', element: <LazyPage><InspectionPage /></LazyPage> },
          { path: 'matches', element: <LazyPage><OrganizerMatchesPage /></LazyPage> },
        ],
      },
      {
        path: '/jury',
        element: <LazyPage><JuryLayout /></LazyPage>,
        children: [
          { index: true, element: <LazyPage><ArenaPage /></LazyPage> },
          { path: 'matches/:matchId', element: <LazyPage><MatchPage /></LazyPage> },
        ],
      },
      {
        path: '/participant',
        element: <LazyPage><ParticipantLayout /></LazyPage>,
        children: [
          { index: true, element: <LazyPage><ParticipantDashboardPage /></LazyPage> },
          { path: 'matches', element: <LazyPage><ParticipantMatchesPage /></LazyPage> },
          { path: 'standings', element: <LazyPage><ParticipantStandingsPage /></LazyPage> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/screen" replace /> },
])