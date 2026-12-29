import assert from 'node:assert/strict'
import { cpus, platform, arch } from 'node:os'
import { openDatabase, listTickets, pageQuery } from './repository.ts'
import { decodeCursor, type Position } from './pagination.ts'
import { priorities, statuses, type Filters } from '../shared/tickets.ts'

// Never open the application database. All runs use identical in-memory data.
const db = openDatabase()
const seed = 427
const size = 100_000
const limit = 50
const samples = 15
let state = seed
function random(n: number) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return Math.floor((state / 2 ** 32) * n)
}

const indexes = db
  .prepare("SELECT sql FROM sqlite_schema WHERE name IN ('queue_order','created_order')")
  .all()
db.exec('DROP INDEX queue_order; DROP INDEX created_order')
const insert = db.prepare(
  'INSERT INTO tickets (id,customer_email,subject,body,created_at,status,priority,tags) VALUES (?,?,?,?,?,?,?,?)',
)
db.exec('BEGIN')
for (let i = 0; i < size; i++) {
  const id = 't_' + i.toString().padStart(6, '0')
  const subject = ['Sign in', 'Reports', 'Billing', 'Integration'][random(4)] + ' issue ' + i
  const body =
    (i % 40 === 0 ? 'Can I reset my workspace? ' : '') +
    'Please check my account. '.repeat(2 + random(14))
  insert.run(
    id,
    id + '@demo.example',
    subject,
    body,
    1_780_000_000_000 + Math.floor(i / 8) * 60000,
    statuses[random(3)],
    priorities[random(4)],
    i % 3 === 0 ? '[]' : JSON.stringify([subject.split(' ')[0].toLowerCase()]),
  )
}
db.exec('COMMIT')
console.log({
  node: process.version,
  sqlite: db.prepare('SELECT sqlite_version() v').get()!.v,
  platform: platform(),
  arch: arch(),
  cpu: cpus()[0].model,
  seed,
  size,
  limit,
  samples,
})

// Simulate a cursor already held by the client on page 1,200.
const deep = db
  .prepare(
    `SELECT priority, created_at, id FROM tickets
  WHERE status IN ('open','in_progress')
  ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
  created_at, id LIMIT 1 OFFSET 59999`,
  )
  .get() as Position

const cases: [string, Filters, Position?][] = [
  ['Active first', { status: 'active' }],
  ['Newest first', { status: 'active', sort: 'newest' }],
  ['Active deep', { status: 'active' }, deep],
  ['Open high', { status: 'open', priority: 'high' }],
  ['Active reset', { status: 'active', q: 'reset' }],
  ['No text match', { q: 'missing-term' }],
]

for (const phase of ['Before', 'After']) {
  if (phase === 'After') for (const index of indexes) db.exec(String(index.sql))
  console.log(phase + ' index')
  for (const [name, filters, after] of cases) {
    const group =
      filters.sort === 'newest' ? undefined : (filters.priority ?? after?.priority ?? 'urgent')
    const example = pageQuery(filters, group, after, limit + 1)
    const plan = db.prepare('EXPLAIN QUERY PLAN ' + example.sql).all(...example.params)
    const run = () => listTickets(db, filters, after, limit)
    run()
    const times = Array.from({ length: samples }, () => {
      const start = performance.now()
      run()
      return performance.now() - start
    }).sort((a, b) => a - b)
    console.log(
      name,
      times[Math.floor(samples / 2)].toFixed(3),
      'ms median',
      plan.map((r) => r.detail).join(', '),
    )
  }
}

// Compare an independent single sort with every page returned by the repository.
const reference = db
  .prepare(
    `SELECT id FROM tickets ORDER BY
  CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
  created_at, id`,
  )
  .all()
let after: Position | undefined
let seen = 0
do {
  const page = listTickets(db, {}, after, limit)
  for (const row of page.tickets) assert.equal(row.id, reference[seen++].id)
  after = page.next_cursor ? decodeCursor(page.next_cursor) : undefined
} while (after)
assert.equal(seen, size)
console.log('Verified all', seen, 'tickets in reference order.')
db.close()
