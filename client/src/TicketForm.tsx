import { useEffect, useState, type FormEvent } from 'react'
import { Check, Clock3, Copy, Mail, Plus, Tag, X } from 'lucide-react'
import {
  statuses,
  priorities,
  validate,
  normalizeTags,
  type FieldErrors,
  type Ticket,
  type TicketChanges,
  type CreateTicket,
} from '../../shared/tickets'
import { request, RequestError } from './api'
import { Marker, Select } from './controls'

function parseTags(text: string) {
  return text.trim() ? text.split(',') : []
}

// The discard prompt and PATCH must agree on what changed. Ignore differences
// in tag casing and spacing because the server normalizes them on write.
function changedFields(
  ticket: Ticket,
  draft: Pick<Ticket, 'status' | 'priority' | 'tags'>,
): TicketChanges {
  const changes: TicketChanges = {}
  if (draft.status !== ticket.status) changes.status = draft.status
  if (draft.priority !== ticket.priority) changes.priority = draft.priority

  const tags = normalizeTags(draft.tags)
  if (tags.length !== ticket.tags.length || tags.some((tag, index) => tag !== ticket.tags[index])) {
    changes.tags = tags
  }
  return changes
}

function TicketHeader({ ticket }: { ticket: Ticket }) {
  const [copied, setCopied] = useState(false)
  const created = new Date(ticket.created_at)
  return (
    <>
      <div className="flex items-center justify-between gap-2 flex-wrap metadata">
        <button
          type="button"
          className="flex items-center gap-1.5 font-semibold"
          title={'Copy ' + ticket.id}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(ticket.id)
              setCopied(true)
              setTimeout(() => setCopied(false), 1600)
            } catch {
              window.prompt('Copy ticket ID', ticket.id)
            }
          }}
        >
          {copied ? (
            <>
              Copied <Check size={14} />
            </>
          ) : (
            <>
              Ticket #{ticket.id.slice(2, 10).toUpperCase()} <Copy size={14} />
            </>
          )}
        </button>
        <time dateTime={ticket.created_at} className="flex items-center gap-1.5">
          <Clock3 size={14} />
          {created.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
        </time>
      </div>
      <h2>{ticket.subject}</h2>
      <div className="sender">
        <Mail size={16} />
        {ticket.customer_email}
      </div>
      <p className="message">{ticket.body}</p>
    </>
  )
}

type Props = {
  ticket?: Ticket
  onDirty: (dirty: boolean) => void
  onSave: (ticket: Ticket) => void
  cancel: () => void
  setSaving: (saving: boolean) => void
  saving: boolean
}

/** Create a ticket when no ticket is supplied. Otherwise stage edits until Save changes. */
export function TicketForm({ ticket, onSave, onDirty, cancel, setSaving, saving }: Props) {
  const [text, setText] = useState({ customer_email: '', subject: '', body: '' })
  const [status, setStatus] = useState(ticket?.status ?? 'open')
  const [priority, setPriority] = useState(ticket?.priority ?? 'medium')
  const [tagText, setTagText] = useState(ticket?.tags.join(', ') ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')

  const tags = parseTags(tagText)
  const newTicket: CreateTicket = { ...text, tags }
  const payload = ticket ? changedFields(ticket, { status, priority, tags }) : newTicket
  const dirty = ticket
    ? Object.keys(payload).length > 0
    : Boolean(tagText || text.body || text.subject || text.customer_email)

  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])

  function validateField(field: string, next: CreateTicket | TicketChanges, force = false) {
    if (errors[field] || force) {
      setErrors({ ...errors, [field]: validate(next)[field] ?? '' })
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || (ticket && !dirty)) return
    const fields = validate(payload)
    setErrors(fields)
    setError('')
    if (Object.keys(fields).length) {
      const form = event.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus())
      return
    }
    setSaving(true)
    try {
      const saved = await request<Ticket>(ticket ? '/' + ticket.id : '', {
        method: ticket ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      onSave(saved)
    } catch (err) {
      if (!(err instanceof RequestError)) {
        setError('Save could not be confirmed. Check the queue before trying again.')
        return
      }

      setErrors(err.fields)
      const visibleFields = ticket
        ? ['status', 'priority', 'tags']
        : ['customer_email', 'subject', 'body', 'tags']
      if (err.code === 'TICKET_NOT_FOUND') {
        setError(
          'This ticket no longer exists. Copy any changes you need before returning to the queue.',
        )
      } else if (!visibleFields.some((field) => err.fields[field])) {
        setError(err.message)
      }
    } finally {
      setSaving(false)
    }
  }

  function field(name: keyof typeof text, label: string, placeholder: string) {
    const props = {
      className: 'control',
      'aria-label': label,
      placeholder,
      value: text[name],
      'aria-invalid': !!errors[name],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const next = { ...text, [name]: e.target.value }
        setText(next)
        validateField(name, { ...newTicket, ...next })
      },
    }
    return (
      <label className="field">
        {label}
        {name === 'body' ? (
          <textarea {...props} rows={5} />
        ) : (
          <input
            {...props}
            type={name === 'customer_email' ? 'email' : 'text'}
            autoFocus={name === 'customer_email'}
            onBlur={() => {
              if (text[name]) validateField(name, newTicket, name === 'customer_email')
            }}
          />
        )}
        {errors[name] && <small role="alert">{errors[name]}</small>}
      </label>
    )
  }

  return (
    <form onSubmit={save} noValidate>
      <fieldset disabled={saving}>
        {ticket ? (
          <>
            <TicketHeader ticket={ticket} />
            <div className="grid grid-cols-2 gap-4">
              <Select
                label="Status"
                items={statuses}
                value={status}
                change={(status) => {
                  setStatus(status)
                  validateField('status', { status })
                }}
                error={errors.status}
                icon={<Marker value={status} />}
              />
              <Select
                label="Priority"
                items={priorities}
                value={priority}
                change={(priority) => {
                  setPriority(priority)
                  validateField('priority', { priority })
                }}
                error={errors.priority}
                icon={<Marker value={priority} />}
              />
            </div>
          </>
        ) : (
          <>
            <div className="flex justify-between items-center">
              <h2 className="!mt-0">New ticket</h2>
              <button type="button" aria-label="Close new ticket" onClick={cancel}>
                <X size={20} />
              </button>
            </div>
            <p className="hint mt-2">
              Priority is assigned automatically. You can adjust it after creation.
            </p>
            {field('customer_email', 'Customer email', 'name@company.com')}
            {field('subject', 'Subject', 'Summarize the issue')}
            {field('body', 'Description', 'What happened?')}
          </>
        )}
        <label className="field">
          Tags
          <span className="relative">
            <Tag size={16} className="tag-icon" />
            <input
              className="control tags"
              aria-label="Tags"
              value={tagText}
              aria-invalid={!!errors.tags}
              onChange={(e) => {
                setTagText(e.target.value)
                validateField('tags', { tags: parseTags(e.target.value) })
              }}
              placeholder="Add tags"
            />
          </span>
          {errors.tags ? (
            <small role="alert">{errors.tags}</small>
          ) : (
            <span className="hint">Separate tags with commas</span>
          )}
        </label>
        {error && (
          <p className="error mt-4" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          {!ticket && (
            <button type="button" className="secondary" onClick={cancel}>
              Cancel
            </button>
          )}
          <button className="primary" disabled={!!ticket && !dirty}>
            {ticket ? <Check size={17} /> : <Plus size={17} />}
            {saving ? 'Saving…' : ticket ? 'Save changes' : 'Create ticket'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
