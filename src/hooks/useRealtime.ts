import { useEffect, useRef, useState, useCallback } from 'react'
import { supabase } from '../data/supabase'
import type { RealtimeChannel } from '@supabase/supabase-js'

export type RealtimeStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

export interface RealtimeTable {
  table: string
  filter?: string
  event?: 'INSERT' | 'UPDATE' | 'DELETE' | '*'
}

export interface UseRealtimeOptions {
  /** Tables to subscribe to (with optional filter). Should be stable or inline; only real changes re-subscribe. */
  tables: RealtimeTable[]
  /** Callback when data changes. Always called with the latest version. */
  onChange: () => void
  /** Fallback polling interval in ms (disabled if 0 or negative). Only polls while disconnected. */
  pollingInterval?: number
  /** Called when connection status changes */
  onStatusChange?: (status: RealtimeStatus) => void
  /** Channel name (must be unique per mounted component) */
  channelName: string
  /** Enable debug logging */
  debug?: boolean
}

export interface UseRealtimeReturn {
  status: RealtimeStatus
  isConnected: boolean
  /** True while fallback polling is the active data source (realtime disconnected). */
  isPolling: boolean
  /** Number of polls executed since mount (for diagnostics). */
  pollCount: number
  /** Value of `supabase.getChannels()` length for this client (diagnostics). */
  channelCount: () => number
  reconnect: () => void
  unsubscribe: () => void
}

/** Stable signature for a set of subscriptions so we only re-subscribe on real change. */
function tablesSignature(tables: RealtimeTable[]): string {
  return tables
    .map((t) => `${t.table}|${t.event ?? '*'}|${t.filter ?? ''}`)
    .sort()
    .join(';')
}

/**
 * Realtime subscription hook with strict disconnect-only polling.
 *
 * - Subscribes once on mount; unsubscribes on unmount.
 * - `tables` / `onChange` are held in refs so parent re-renders never churn the channel.
 * - Fallback polling starts ONLY when the channel reports CHANNEL_ERROR / TIMED_OUT / CLOSED
 *   or the browser goes offline, and stops as soon as the channel is SUBSCRIBED again.
 * - Guarantees at most one channel per hook instance (and removes it on cleanup).
 */
export function useRealtime(options: UseRealtimeOptions): UseRealtimeReturn {
  const {
    tables,
    onChange,
    pollingInterval = 15000,
    onStatusChange,
    channelName,
    debug = false,
  } = options

  const [status, setStatus] = useState<RealtimeStatus>('connecting')
  const [isPolling, setIsPolling] = useState(false)
  const [pollCount, setPollCount] = useState(0)

  const channelRef = useRef<RealtimeChannel | null>(null)
  const pollingRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  // Latest callbacks/values in refs so subscription never needs to change identity.
  const onChangeRef = useRef(onChange)
  const onStatusChangeRef = useRef(onStatusChange)
  const tablesRef = useRef(tables)
  const pollingIntervalRef = useRef(pollingInterval)
  const debugRef = useRef(debug)

  onChangeRef.current = onChange
  onStatusChangeRef.current = onStatusChange
  tablesRef.current = tables
  pollingIntervalRef.current = pollingInterval
  debugRef.current = debug

  const log = useCallback((msg: string) => {
    if (debugRef.current) console.log(`[Realtime:${channelName}] ${msg}`)
  }, [channelName])

  const updateStatus = useCallback((newStatus: RealtimeStatus) => {
    if (!mountedRef.current) return
    setStatus(newStatus)
    onStatusChangeRef.current?.(newStatus)
    log(`Status: ${newStatus}`)
  }, [log])

  const stopPolling = useCallback(() => {
    if (pollingRef.current !== null) {
      clearInterval(pollingRef.current)
      pollingRef.current = null
      if (mountedRef.current) setIsPolling(false)
      log('Polling stopped')
    }
  }, [log])

  const startPolling = useCallback(() => {
    const interval = pollingIntervalRef.current
    if (interval <= 0) return
    if (pollingRef.current !== null) return // already polling
    if (mountedRef.current) setIsPolling(true)
    log(`Polling started (${interval}ms) — realtime disconnected`)
    pollingRef.current = window.setInterval(() => {
      if (!mountedRef.current) return
      log('Poll tick')
      setPollCount((c) => c + 1)
      onChangeRef.current()
    }, interval)
  }, [log])

  const removeChannel = useCallback(() => {
    if (channelRef.current) {
      log('Removing channel')
      supabase.removeChannel(channelRef.current)
      channelRef.current = null
    }
  }, [log])

  const createChannel = useCallback(() => {
    if (!mountedRef.current) return
    if (channelRef.current) return // already have one — never open a second

    updateStatus('connecting')
    log('Creating channel')

    const channel = supabase.channel(channelName)

    for (const { table, filter, event = '*' } of tablesRef.current) {
      channel.on(
        'postgres_changes',
        { event, schema: 'public', table, ...(filter ? { filter } : {}) },
        () => {
          if (!mountedRef.current) return
          log(`Change on ${table}`)
          onChangeRef.current()
        }
      )
    }

    channel.subscribe((subStatus) => {
      if (!mountedRef.current) return
      switch (subStatus) {
        case 'SUBSCRIBED':
          log('SUBSCRIBED')
          updateStatus('connected')
          stopPolling() // realtime healthy → no polling
          break
        case 'CHANNEL_ERROR':
        case 'TIMED_OUT':
        case 'CLOSED':
          log(`${subStatus}`)
          updateStatus('disconnected')
          startPolling() // realtime down → poll as fallback
          break
      }
    })

    channelRef.current = channel
  }, [channelName, updateStatus, startPolling, stopPolling, log])

  const reconnect = useCallback(() => {
    log('Manual reconnect')
    stopPolling()
    removeChannel()
    createChannel()
  }, [stopPolling, removeChannel, createChannel, log])

  const channelCount = useCallback(() => supabase.getChannels().length, [])

  // Browser online/offline handling. Stable deps only → bound once.
  useEffect(() => {
    const handleOnline = () => {
      log('Browser online → reconnecting realtime')
      reconnect()
    }
    const handleOffline = () => {
      log('Browser offline → polling')
      updateStatus('disconnected')
      startPolling()
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      updateStatus('disconnected')
      startPolling()
    }
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [reconnect, updateStatus, startPolling, log])

  // Subscribe once on mount; unsubscribe on unmount.
  useEffect(() => {
    mountedRef.current = true
    createChannel()
    return () => {
      mountedRef.current = false
      stopPolling()
      removeChannel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // If the table set genuinely changes (different tables), re-subscribe.
  const signature = tablesSignature(tables)
  const prevSignature = useRef(signature)
  useEffect(() => {
    if (prevSignature.current === signature) return
    prevSignature.current = signature
    log('Subscription tables changed → resubscribing')
    removeChannel()
    createChannel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  return {
    status,
    isConnected: status === 'connected',
    isPolling,
    pollCount,
    channelCount,
    reconnect,
    unsubscribe: removeChannel,
  }
}