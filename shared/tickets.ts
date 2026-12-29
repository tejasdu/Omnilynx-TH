// This order drives both the SQLite page traversal and the priority dropdown.
export const priorities = ['urgent', 'high', 'medium', 'low'] as const
export const statuses = ['open', 'in_progress', 'resolved'] as const
export type Priority = (typeof priorities)[number]
export type Status = (typeof statuses)[number]
export interface Summary {
  id: string
  customer_email: string
  subject: string
  status: Status
  priority: Priority
  created_at: string
}
export interface Ticket extends Summary {
  body: string
  tags: string[]
}
export type CreateTicket = Pick<Ticket, 'subject' | 'body' | 'customer_email'> & { tags?: string[] }
export type TicketChanges = Partial<Pick<Ticket, 'priority' | 'status' | 'tags'>>
export const sortOrders = ['priority', 'newest', 'oldest'] as const
export type SortOrder = (typeof sortOrders)[number]
export type Filters = { status?: Status | 'active'; priority?: Priority; q?: string; sort?: SortOrder }

export function shortId(id: string) {
  return '#' + id.slice(2, 10).toUpperCase()
}
export type Inbox = { tickets: Summary[]; next_cursor: string | null }
export type FieldErrors = Record<string, string>

export const limits = { subject: 200, body: 10000, tags: 10, tag: 30 }
export function normalizeTags(tags: string[]) {
  return [...new Set(tags.map((tag) => tag.trim().toLowerCase()))]
}

// Cover common unquoted addresses. Delivery and mailbox ownership require verification.
function validEmail(value: string) {
  const email = value.trim()
  if (email.length > 254) return false
  const [local, domain, extra] = email.split('@')
  if (!domain || extra !== undefined || local.length > 64) return false
  if (!local.split('.').every((part) => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part))) return false
  const labels = domain.split('.')
  return (
    labels.length >= 2 && labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  )
}

/** Check ticket content for both React and Fastify. The API must check JSON types first. */
export function validate(input: CreateTicket | TicketChanges): FieldErrors {
  const errors: FieldErrors = {}
  if ('customer_email' in input) {
    if (!validEmail(input.customer_email)) errors.customer_email = 'Enter a valid email address.'
    for (const field of ['subject', 'body'] as const) {
      const value = input[field].trim()
      if (value.includes('\0')) errors[field] = 'Remove null characters.'
      else if (!value) errors[field] = field === 'subject' ? 'Enter a subject.' : 'Enter a description.'
      else if ([...value].length > limits[field])
        errors[field] = `Use at most ${limits[field]} characters.`
    }
  }
  if (input.tags) {
    const tags = normalizeTags(input.tags)
    if (tags.length > limits.tags) errors.tags = `Use up to ${limits.tags} tags.`
    else if (tags.some((tag) => !tag || tag.includes(',') || [...tag].length > limits.tag))
      errors.tags = `Use 1–${limits.tag} characters per tag. Separate tags with commas.`
  }
  return errors
}
