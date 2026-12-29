import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Inbox as InboxIcon, Plus } from 'lucide-react'
import type { Filters, Ticket } from '../../shared/tickets'
import { useInbox } from './useInbox'
import { request, RequestError } from './api'
import { TicketForm } from './TicketForm'
import { TicketList } from './TicketList'
import { Toolbar } from './controls'

const narrow = () => window.matchMedia('(max-width: 760px)').matches

/** Coordinate the queue and the editor. A filter change can hide a row while its draft stays open. */
export function App() {
  const inbox = useInbox()
  const { page, loading, error, filters, change, urgentCount } = inbox
  const [selectedId, setSelectedId] = useState<string>()
  const [ticket, setTicket] = useState<Ticket>()
  const [detailError, setDetailError] = useState<RequestError>()
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [searchReset, resetSearch] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const pane = useRef<HTMLElement>(null)
  const lastRow = useRef<HTMLButtonElement | null>(null)
  const detailRequest = useRef<AbortController>(null)
  const firstPageLoad = useRef(true)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!page) return
    if (firstPageLoad.current && !creating && !narrow() && page.tickets.length)
      openTicket(page.tickets[0].id)
    firstPageLoad.current = false
  }, [page])

  function canLeave() {
    if (saving) return false
    return !dirty || window.confirm('Discard unsaved changes?')
  }

  // Initialise a fresh draft even when reloading the same ticket ID.
  function showTicket(data: Ticket) {
    setTicket(data)
    setFormKey((n) => n + 1)
  }

  // A slow response for the previous selection must never replace the current editor.
  async function openTicket(id: string) {
    detailRequest.current?.abort()
    const controller = new AbortController()
    detailRequest.current = controller
    setSelectedId(id)
    setCreating(false)
    setTicket(undefined)
    setNotice('')
    setDetailError(undefined)
    pane.current?.scrollTo(0, 0)
    try {
      const data = await request<Ticket>('/' + id, { signal: controller.signal })
      if (!controller.signal.aborted) showTicket(data)
    } catch (err) {
      if (controller.signal.aborted) return
      setDetailError(
        err instanceof RequestError
          ? err
          : new RequestError(0, { code: 'NETWORK_ERROR', message: 'Could not load this ticket.' }),
      )
    }
  }

  function refresh() {
    inbox.refresh()
    // A queue refresh must never discard a draft or interrupt a save.
    if (saving || creating || dirty) {
      if (dirty && !saving) setNotice('Unsaved edits kept. Only the queue will refresh.')
      return
    }
    if (selectedId) openTicket(selectedId)
  }

  function goBack() {
    if (!canLeave()) return
    if (creating) setCreating(false)
    else {
      detailRequest.current?.abort()
      setSelectedId(undefined)
      setTicket(undefined)
    }
    requestAnimationFrame(() => lastRow.current?.focus())
  }

  function showQueue(next: Filters) {
    // Desktop keeps the editor mounted. A phone has room for only one pane.
    if (narrow()) {
      if (!canLeave()) return
      detailRequest.current?.abort()
      setCreating(false)
      setSelectedId(undefined)
      setTicket(undefined)
    }
    change(next)
    resetSearch((n) => n + 1)
  }

  function handleSave(data: Ticket) {
    detailRequest.current?.abort()
    setNotice(creating ? 'Ticket created' : 'Changes saved')
    setCreating(false)
    setSelectedId(data.id)
    showTicket(data)
    inbox.refresh()
  }

  const outsideCurrentPage =
    ticket && page && !loading && !error && !page.tickets.some((row) => row.id === ticket.id)

  return (
    <div className={'app ' + (creating || selectedId ? 'show-detail' : '')}>
      <header>
        <div className="frame flex items-center justify-between gap-4">
          <div className="flex items-center">
            <img src="/mark.svg" width="38" height="38" alt="" />
            <span className="brand">OmniLynx</span>
            <h1>
              <span>Support </span>inbox
            </h1>
          </div>
          <button
            type="button"
            className="urgent-shortcut"
            disabled={saving}
            title={
              urgentCount === undefined
                ? 'Count unavailable. Show unresolved urgent tickets'
                : 'Show all open and in-progress urgent tickets'
            }
            onClick={() => showQueue({ status: 'active', priority: 'urgent' })}
          >
            <span aria-live="polite" aria-atomic="true">
              Urgent · {urgentCount ?? '—'}
              <span className="sr-only">
                {' '}
                {urgentCount === undefined ? 'count unavailable' : 'unresolved tickets'}
              </span>
            </span>
          </button>
          <button
            className="primary new"
            disabled={saving || creating}
            onClick={() => {
              if (!canLeave()) return
              setCreating(true)
              setNotice('')
              pane.current?.scrollTo(0, 0)
            }}
          >
            <Plus size={18} />
            New ticket
          </button>
        </div>
      </header>
      <main className="frame">
        <Toolbar
          key={searchReset}
          filters={filters}
          change={change}
          busy={loading || saving}
          refresh={refresh}
        />
        <div className="panels">
          <TicketList
            inbox={inbox}
            selected={creating ? undefined : selectedId}
            onClear={() => showQueue({})}
            onSelect={(id, row) => {
              if (!canLeave()) return
              lastRow.current = row
              openTicket(id)
              if (narrow()) requestAnimationFrame(() => pane.current?.focus())
            }}
          />
          <section className="panel detail" aria-label="Ticket details" tabIndex={-1} ref={pane}>
            <button className="back" onClick={goBack}>
              <ArrowLeft size={17} />
              {creating && ticket ? 'Back to ticket' : 'Back to inbox'}
            </button>
            {creating || ticket ? (
              <>
                {!creating && outsideCurrentPage && (
                  <p className="info">
                    This ticket is outside the current queue view.{' '}
                    <button
                      type="button"
                      className="underline font-semibold"
                      disabled={saving}
                      onClick={() => showQueue({ q: ticket.id })}
                    >
                      Show in queue
                    </button>
                  </p>
                )}
                <TicketForm
                  key={creating ? 'new' : selectedId + '-' + formKey}
                  ticket={creating ? undefined : ticket}
                  onSave={handleSave}
                  onDirty={setDirty}
                  cancel={goBack}
                  saving={saving}
                  setSaving={setSaving}
                />
              </>
            ) : selectedId ? (
              detailError ? (
                <div className="empty" role="alert">
                  {detailError.message}
                  {detailError.status === 404 ? (
                    <button
                      className="secondary"
                      onClick={() => {
                        goBack()
                        inbox.refresh()
                      }}
                    >
                      Return to queue
                    </button>
                  ) : (
                    <button className="secondary" onClick={() => openTicket(selectedId)}>
                      Retry
                    </button>
                  )}
                </div>
              ) : (
                <div className="empty">Loading ticket…</div>
              )
            ) : (
              <div className="empty">
                <InboxIcon size={30} />
                Select a ticket to see its details
              </div>
            )}
          </section>
        </div>
      </main>
      {notice && (
        <div role="status" className="notice">
          <Check size={18} />
          {notice}
        </div>
      )}
    </div>
  )
}
