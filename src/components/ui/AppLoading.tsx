import { useEffect, useState } from 'react'

/**
 * Loading indicator shown while a lazy-loaded route chunk is being fetched.
 * Includes a minimum display time to avoid flicker on fast connections.
 */
export function AppLoading() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300)
    return () => clearTimeout(timer)
  }, [])

  if (!visible) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/90 backdrop-blur-sm">
      <div className="text-center">
        <div className="w-16 h-16 border-4 border-gold-400 border-t-transparent rounded-full animate-spin motion-reduce:animate-none mx-auto mb-4"></div>
        <p className="font-display text-xl uppercase tracking-tight text-gold-400">Roboko</p>
        <p className="mt-2 text-cream-300/60">Loading page…</p>
      </div>
    </div>
  )
}