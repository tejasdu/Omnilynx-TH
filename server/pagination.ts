import { priorities, type Priority, type SortOrder } from '../shared/tickets.ts'

/** Last row shown to the agent. The ID breaks ties within the same millisecond. */
export type Position = { priority: Priority; created_at: number; id: string }

export function encodeCursor({ priority, created_at, id }: Position, sort: SortOrder = 'priority') {
  return Buffer.from(JSON.stringify([sort, priority, created_at, id])).toString('base64url')
}

// A cursor is just a position. Treat it like any other untrusted query parameter.
export function decodeCursor(value: string, sort: SortOrder = 'priority'): Position | undefined {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
    if (!Array.isArray(parsed) || parsed.length !== 4 || parsed[0] !== sort) return
    const [, priority, created_at, id] = parsed
    if (
      !priorities.includes(priority) ||
      !Number.isSafeInteger(created_at) ||
      typeof id !== 'string' ||
      !/^t_[a-z0-9-]+$/.test(id)
    )
      return
    const position = { priority, created_at, id }
    if (encodeCursor(position, sort) === value) return position
  } catch {
    return undefined
  }
}
