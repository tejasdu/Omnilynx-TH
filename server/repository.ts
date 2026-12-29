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

const summaryColumns = 'id, customer_email, subject, status, priority, created_at'

type Row = Omit<Summary, 'created_at'> & { created_at: number }
function summary(row: Row): Summary {
  return { ...row, created_at: new Date(row.created_at).toISOString() }
}

/** Build one priority group's query. The benchmark explains this same SQL. */
export function pageQuery(
  filters: Filters,
  priority: Priority,
  after: Position | undefined,
  limit: number,
) {
  const clauses = ['priority = ?']
  const params: (string | number)[] = [priority]
  // The cursor only bounds its own group. An older ticket in the next
  // priority group is still eligible for this page.
  if (after?.priority === priority) {
    clauses.push('(created_at, id) > (?, ?)')
    params.push(after.created_at, after.id)
  }
  if (filters.status === 'active') clauses.push("status IN ('open', 'in_progress')")
  else if (filters.status) {
    clauses.push('status = ?')
    params.push(filters.status)
  }
  for (const term of filters.q?.trim().split(/\s+/) ?? []) {
    if (!term) continue
    // instr treats % and _ literally. Each term can match either field.
    clauses.push('(instr(lower(subject), lower(?)) OR instr(lower(body), lower(?)))')
    params.push(term, term)
  }
  const sql = `SELECT ${summaryColumns} FROM tickets WHERE ${clauses.join(' AND ')}
    ORDER BY created_at, id LIMIT ?`
  return { sql, params: [...params, limit] }
}

/**
 * Fill one page in severity order. Reading at most four index ranges lets
 * SQLite use (priority, created_at, id) without sorting by a CASE expression.
 */
export function listTickets(db: DatabaseSync, filters: Filters, after?: Position, limit = 50): Inbox {
  const rows: Row[] = []
  const startIndex = after ? priorities.indexOf(after.priority) : 0
  const remainingPriorities = filters.priority ? [filters.priority] : priorities.slice(startIndex)

  for (const priority of remainingPriorities) {
    const rowsNeeded = limit + 1 - rows.length
    const { sql, params } = pageQuery(filters, priority, after, rowsNeeded)
    rows.push(...(db.prepare(sql).all(...params) as Row[]))
    if (rows.length > limit) break
  }
  // Peek one row ahead, but resume after the last row actually returned.
  return {
    tickets: rows.slice(0, limit).map(summary),
    next_cursor: rows.length > limit ? encodeCursor(rows[limit - 1]) : null,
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
