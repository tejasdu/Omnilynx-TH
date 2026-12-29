import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { classify } from './classify.ts'
import { encodeCursor, type Position } from './pagination.ts'
import {
  priorities,
  normalizeTags,
  type CreateTicket,
  type Filters,
  type Inbox,
  type Priority,
  type Summary,
  type Ticket,
  type TicketChanges,
} from '../shared/tickets.ts'

export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  return db
}

const activeStatus = "status IN ('open', 'in_progress')"

// Ignore the visible page and filters so an agent can spot urgent work from any view.
export function countUrgent(db: DatabaseSync) {
  const row = db
    .prepare(`SELECT count(*) AS total FROM tickets WHERE priority = 'urgent' AND ${activeStatus}`)
    .get()!
  return Number(row.total)
}

const summaryColumns = 'id, customer_email, subject, status, priority, created_at'

type Row = Omit<Summary, 'created_at'> & { created_at: number }
function summary(row: Row): Summary {
  return { ...row, created_at: new Date(row.created_at).toISOString() }
}

// Suggestions come from saved tickets, including those outside the current page.
export function listTags(db: DatabaseSync) {
  const rows = db
    .prepare(
      `
    SELECT DISTINCT tag.value AS name FROM tickets, json_each(tickets.tags) AS tag
    WHERE tickets.tags <> '[]' ORDER BY name
  `,
    )
    .all()
  return rows.map((row) => String(row.name))
}

/** Build the same query used for browsing and EXPLAIN in the benchmark. */
export function pageQuery(
  filters: Filters,
  priority: Priority | undefined,
  after: Position | undefined,
  limit: number,
) {
  const clauses: string[] = []
  const params: (string | number)[] = []
  const descending = filters.sort === 'newest'
  if (priority) {
    clauses.push('priority = ?')
    params.push(priority)
  }
  // Date sorting uses one range. In priority order, the cursor only bounds
  // its own group, so an older record in the next group is still eligible.
  if (after && (priority === undefined || priority === after.priority)) {
    clauses.push(`(created_at, id) ${descending ? '<' : '>'} (?, ?)`)
    params.push(after.created_at, after.id)
  }
  if (filters.status === 'active') clauses.push(activeStatus)
  else if (filters.status) {
    clauses.push('status = ?')
    params.push(filters.status)
  }
  const query = filters.q?.trim() ?? ''
  const shortId = /^(?:ticket\s+)?#([a-f0-9]{8})$/i.exec(query)
  if (/^t_[a-f0-9-]{36}$/i.test(query)) {
    clauses.push('id = ?')
    params.push(query.toLowerCase())
  } else if (shortId) {
    // Short IDs are prefixes. Return all matches in case two IDs start alike.
    clauses.push('id GLOB ?')
    params.push('t_' + shortId[1].toLowerCase() + '*')
  } else if (query) {
    for (const term of query.split(/\s+/)) {
      // instr treats % and _ literally. Match tag values, not JSON punctuation.
      const matches = [
        'instr(lower(subject), lower(?))',
        'instr(lower(body), lower(?))',
        "(tags <> '[]' AND EXISTS (SELECT 1 FROM json_each(tags) WHERE instr(value, ?)))",
      ]
      params.push(term, term, term.toLowerCase())
      if (/^[a-f0-9]{8}$/i.test(term)) {
        matches.push('id GLOB ?')
        params.push('t_' + term.toLowerCase() + '*')
      }
      clauses.push('(' + matches.join(' OR ') + ')')
    }
  }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
  const order = descending ? 'created_at DESC, id DESC' : 'created_at, id'
  const sql = `SELECT ${summaryColumns} FROM tickets ${where} ORDER BY ${order} LIMIT ?`
  return { sql, params: [...params, limit] }
}

/**
 * Date sorts use one range. Priority order uses up to four ranges so
 * SQLite can use (priority, created_at, id) without sorting by a CASE expression.
 */
export function listTickets(db: DatabaseSync, filters: Filters, after?: Position, limit = 50): Inbox {
  const rows: Row[] = []
  const startIndex = after ? priorities.indexOf(after.priority) : 0
  const byDate = filters.sort === 'newest' || filters.sort === 'oldest'
  const groups = byDate || filters.priority ? [filters.priority] : priorities.slice(startIndex)

  for (const priority of groups) {
    const rowsNeeded = limit + 1 - rows.length
    const { sql, params } = pageQuery(filters, priority, after, rowsNeeded)
    rows.push(...(db.prepare(sql).all(...params) as Row[]))
    if (rows.length > limit) break
  }
  // Peek one row ahead, but resume after the last row actually returned.
  return {
    tickets: rows.slice(0, limit).map(summary),
    next_cursor: rows.length > limit ? encodeCursor(rows[limit - 1], filters.sort) : null,
  }
}

export function getTicket(db: DatabaseSync, id: string): Ticket | undefined {
  const row = db.prepare(`SELECT ${summaryColumns}, body, tags FROM tickets WHERE id = ?`).get(id) as
    | (Row & { body: string; tags: string })
    | undefined
  if (!row) return
  return { ...summary(row), body: row.body, tags: JSON.parse(row.tags) }
}

/** Seed rows supply historical timestamps and statuses. API-created tickets use the defaults. */
export function insertTicket(
  db: DatabaseSync,
  data: CreateTicket,
  createdAt = Date.now(),
  status: Ticket['status'] = 'open',
) {
  const id = 't_' + randomUUID()
  db.prepare(
    `INSERT INTO tickets (id, customer_email, subject, body, created_at, priority, status, tags)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    data.customer_email.trim(),
    data.subject.trim(),
    data.body.trim(),
    createdAt,
    classify(data.subject, data.body),
    status,
    JSON.stringify(normalizeTags(data.tags ?? [])),
  )
  return getTicket(db, id)!
}

export function updateTicket(db: DatabaseSync, id: string, changes: TicketChanges) {
  // The route rejects explicit nulls. COALESCE keeps omitted fields unchanged,
  // while an explicit empty tags array clears all tags.
  const result = db
    .prepare(
      `UPDATE tickets SET status = coalesce(?, status),
    priority = coalesce(?, priority), tags = coalesce(?, tags) WHERE id = ?`,
    )
    .run(
      changes.status ?? null,
      changes.priority ?? null,
      changes.tags ? JSON.stringify(normalizeTags(changes.tags)) : null,
      id,
    )
  return result.changes ? getTicket(db, id) : undefined
}
