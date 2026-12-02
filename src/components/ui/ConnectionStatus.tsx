import type { RealtimeStatus } from '../../hooks/useRealtime'
import { useEffect, useState } from 'react'

/**
 * Combined connection status indicator showing:
 * - Realtime connection status (LIVE/RECONNECTING/OFFLINE)
 * - Network status (Online/Offline)
 * - App update available prompt
 *
 * One pulse in the app, and it is the live dot. Everything else is static.
 */
export function ConnectionStatus({
  status,
  pollCount = 0,
}: {
  status: RealtimeStatus
  pollCount?: number
}) {
  const [isOnline, setIsOnline] = useState(true)
  const [updateAvailable, setUpdateAvailable] = useState(false)

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    const handleUpdate = () => setUpdateAvailable(true)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('sw-update-available', handleUpdate)

    setIsOnline(navigator.onLine)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('sw-update-available', handleUpdate)
    }
  }, [])

  // Determine display status
  if (!isOnline) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-1 font-mono text-xs font-bold text-brand-800 ring-1 ring-brand-600/30">
        <span className="h-2 w-2 rounded-full bg-brand-600" />
        OFFLINE (Network)
      </span>
    )
  }

  if (updateAvailable) {
    return (
      <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-gold-50 px-2.5 py-1 font-mono text-xs font-bold text-gold-700 ring-1 ring-gold-500/40">
        <span className="h-2 w-2 rounded-full bg-gold-500" />
        UPDATE READY
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="ml-1 font-bold text-gold-800 underline underline-offset-2 hover:text-gold-700"
        >
          Reload
        </button>
      </span>
    )
  }

  if (status === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gold-50 px-2.5 py-1 font-mono text-xs font-bold text-gold-700 ring-1 ring-gold-500/40">
        <span className="h-2 w-2 animate-pulse rounded-full bg-gold-500 motion-reduce:animate-none" />
        LIVE
      </span>
    )
  }
  if (status === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gold-50 px-2.5 py-1 font-mono text-xs font-bold text-gold-700 ring-1 ring-gold-500/40">
        <span className="h-2 w-2 rounded-full bg-gold-500" />
        RECONNECTING…
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-1 font-mono text-xs font-bold text-brand-800 ring-1 ring-brand-600/30">
      <span className="h-2 w-2 rounded-full bg-brand-600" />
      OFFLINE (Realtime)
      {pollCount > 0 && (
        <span className="text-brand-600/80">· poll {pollCount}</span>
      )}
    </span>
  )
}
