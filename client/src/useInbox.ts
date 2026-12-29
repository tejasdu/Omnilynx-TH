import { useEffect, useState } from 'react'
import type { Filters, Inbox } from '../../shared/tickets'
import { request, RequestError } from './api'

/** Fetch one filtered page. Changing filters or saving a ticket invalidates the cursor history. */
export function useInbox() {
  const [filters, setFilters] = useState<Filters>({ status: 'active' })
  // Only keep the cursors needed to step back. Each page is read from the server.
  const [history, setHistory] = useState<string[]>([])
  const cursor = history.at(-1)
  const [page, setPage] = useState<Inbox>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [reload, setReload] = useState(0)
  useEffect(() => {
    // Ten rows make the second page reachable in the small demo inbox.
    const query = new URLSearchParams({ limit: '10' })
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
    if (cursor) query.set('cursor', cursor)
    const controller = new AbortController()
    setLoading(true)
    setError(undefined)
    request<Inbox>('?' + query, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPage(data)
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(err instanceof RequestError ? err.message : 'Could not load the queue.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [filters, reload, cursor])

  return {
    page,
    loading,
    error,
    filters,
    pageNumber: history.length + 1,
    change: (next: Filters) => {
      setHistory([])
      setFilters(next)
    },
    refresh: () => {
      setHistory([])
      setReload((n) => n + 1)
    },
    next: () => {
      if (page?.next_cursor) setHistory([...history, page.next_cursor])
    },
    previous: () => setHistory(history.slice(0, -1)),
  }
}
