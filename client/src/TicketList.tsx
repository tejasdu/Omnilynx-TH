import { useEffect, useRef, useState } from 'react'
import { SearchX } from 'lucide-react'
import { shortId } from '../../shared/tickets'
import { Badge } from './controls'
import type { useInbox } from './useInbox'

type Props = {
  inbox: ReturnType<typeof useInbox>
  selected?: string
  onSelect: (id: string, row: HTMLButtonElement) => void
  onClear: () => void
}

function age(timestamp: string, now: number) {
  const minutes = Math.floor((now - Date.parse(timestamp)) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + 'm ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago'
  return Math.floor(minutes / 1440) + 'd ago'
}

export function TicketList({ inbox, selected, onSelect, onClear }: Props) {
  const { page, pageNumber, loading, error, refresh, previous, next } = inbox
  const [now, setNow] = useState(Date.now)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    list.current?.scrollTo(0, 0)
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [page])

  return (
    <section aria-label="Ticket queue" className="panel queue" aria-busy={loading}>
      <div className="rows" ref={list}>
        {error ? (
          <div className="empty" role="alert">
            {error}
            <button className="secondary" onClick={refresh}>
              Retry
            </button>
          </div>
        ) : !page ? (
          <div className="empty">Loading tickets…</div>
        ) : !page.tickets.length ? (
          <div className="empty">
            <SearchX size={28} />
            <strong>No tickets found</strong>
            <button className="secondary" onClick={onClear}>
              Clear filters
            </button>
          </div>
        ) : (
          page.tickets.map((row) => (
            <button
              key={row.id}
              className="row"
              aria-current={row.id === selected}
              onClick={(event) => onSelect(row.id, event.currentTarget)}
            >
              <span className="flex justify-between items-center gap-4">
                <span className="truncate font-semibold">{row.subject}</span>
                <time dateTime={row.created_at} title={new Date(row.created_at).toLocaleString()}>
                  {age(row.created_at, now)}
                </time>
              </span>
              <span className="block truncate email">{row.customer_email}</span>
              <span className="flex items-center gap-2">
                <Badge value={row.priority} />
                <Badge value={row.status} />
                <span className="row-id">{shortId(row.id)}</span>
              </span>
            </button>
          ))
        )}
      </div>
      {!error && (pageNumber > 1 || page?.next_cursor) && (
        <nav className="pager" aria-label="Queue pages">
          <button disabled={loading || pageNumber === 1} onClick={previous}>
            Previous
          </button>
          <span>Page {pageNumber}</span>
          <button disabled={loading || !page?.next_cursor} onClick={next}>
            Next
          </button>
        </nav>
      )}
    </section>
  )
}
