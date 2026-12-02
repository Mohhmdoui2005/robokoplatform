import { useState, useCallback } from 'react'

type QueueItem = { type: string; payload: unknown }

export function useOfflineQueue() {
  const [queue, setQueue] = useState<QueueItem[]>([])

  const enqueue = useCallback((item: QueueItem) => {
    setQueue((prev) => [...prev, item])
  }, [])

  const remove = useCallback((index: number) => {
    setQueue((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const processQueue = useCallback(async () => {
    // Stub - no actual processing
  }, [])

  return { queue, enqueue, remove, processQueue, isOnline: true }
}