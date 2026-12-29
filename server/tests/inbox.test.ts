import { test, expect, onTestFinished } from 'vitest'
import { classify } from '../classify.ts'
import { openDatabase, insertTicket } from '../repository.ts'
import { buildApp } from '../app.ts'

test.each([
  ['Feature request', 'We also had an OUTAGE.', 'urgent'],
  ['I can’t   log in', 'After the reset', 'high'],
  ['Could I get an invoice copy?', 'ASAP', 'low'],
  ['URGENT', 'Please help with my plan', 'medium'],
])('classifies %s', (subject, body, priority) => {
  expect(classify(subject, body)).toBe(priority)
})

const data = {
  customer_email: 'a@studio.example',
  subject: 'Login issue',
  body: 'Cannot log in after reset',
}

function setup() {
  const db = openDatabase()
  const app = buildApp(db)
  onTestFinished(async () => {
    await app.close()
    db.close()
  })
  return { app, db }
}

test('POST classifies once, normalizes tags and returns a readable Location', async () => {
  const { app } = setup()
  const result = await app
    .inject()
    .post('/api/tickets')
    .payload({ ...data, tags: [' Auth ', 'auth'] })
  expect(result.statusCode).toBe(201)
  expect(result.json()).toMatchObject({ ...data, priority: 'high', status: 'open', tags: ['auth'] })
  expect((await app.inject().get(result.headers.location!)).json()).toEqual(result.json())
})

test('invalid creations leave no rows', async () => {
  const { app } = setup()
  for (const bad of [{ subject: ' ' }, { priority: 'low' }, { tags: [' '] }, { body: 1 }]) {
    const res = await app
      .inject()
      .post('/api/tickets')
      .payload({ ...data, ...bad })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('VALIDATION_ERROR')
  }
  expect((await app.inject().get('/api/tickets')).json().tickets).toEqual([])
})

test('search matches both fields and applies priority and status together', async () => {
  const { db, app } = setup()
  const match = insertTicket(db, data)
  insertTicket(db, data, 1, 'resolved')
  insertTicket(db, { ...data, body: 'reset email missing' })
  insertTicket(db, { ...data, subject: 'Access' })
  const url = '/api/tickets?status=active&priority=high&q=RESET%20login'
  const rows = (await app.inject().get(url)).json().tickets
  expect(rows).toMatchObject([{ id: match.id }])
  expect(rows[0]).not.toHaveProperty('body')
  expect((await app.inject().get('/api/tickets?q=%25')).json().tickets).toEqual([])
})

test('partial updates preserve agent priority and omitted tags, [] clears tags', async () => {
  const { db, app } = setup()
  const url = '/api/tickets/' + insertTicket(db, data).id
  await app
    .inject()
    .patch(url)
    .payload({ priority: 'low', tags: ['Review'] })
  await app.inject().patch(url).payload({ status: 'resolved' })
  expect((await app.inject().get(url)).json()).toMatchObject({
    priority: 'low',
    status: 'resolved',
    tags: ['review'],
  })
  expect((await app.inject().patch(url).payload({ tags: [] })).json().tags).toEqual([])
})

test('invalid edits cannot partially update a ticket', async () => {
  const { app, db } = setup()
  const original = insertTicket(db, data)
  const path = '/api/tickets/' + original.id
  for (const change of [{ status: 'active', priority: 'low' }, { tags: null }, {}, { id: 'changed' }]) {
    const result = await app.inject().patch(path).payload(change)
    expect(result.statusCode).toBe(400)
    if (change.status) expect(result.json().error.fields.status).toContain('resolved')
  }
  expect((await app.inject().get(path)).json()).toEqual(original)
  expect((await app.inject().get('/api/tickets/missing')).statusCode).toBe(404)
})

test('priority beats age, then FIFO and stable ID order break ties', async () => {
  const { db, app } = setup()
  const low = insertTicket(db, { ...data, body: 'feature request' }, 1)
  const tied = [insertTicket(db, data, 10).id, insertTicket(db, data, 10).id].sort()
  const older = insertTicket(db, data, 5)
  const urgent = insertTicket(db, { ...data, body: 'Outage!' }, 30)
  const page = (await app.inject().get('/api/tickets')).json()
  expect(page.tickets.map((t: { id: string }) => t.id)).toEqual([urgent.id, older.id, ...tied, low.id])
})

test('cursor walks tied rows across priority boundaries exactly once', async () => {
  const { db, app } = setup()
  const ids = Array.from({ length: 53 }, () => insertTicket(db, data, 100).id).sort()
  const urgent = insertTicket(db, { ...data, body: 'Outage' }, 200)
  insertTicket(db, data, 20, 'resolved')
  const seen: string[] = []
  let cursor: string | null = null
  do {
    const result = await app
      .inject()
      .get('/api/tickets')
      .query({
        status: 'active',
        limit: '7',
        ...(cursor ? { cursor } : {}),
      })
    expect(result.statusCode).toBe(200)
    const page = result.json()
    expect(page.tickets.length).toBeLessThanOrEqual(7)
    for (const row of page.tickets) seen.push(row.id)
    expect(seen.length).toBeLessThanOrEqual(54)
    cursor = page.next_cursor
  } while (cursor)
  expect(cursor).toBeNull()
  expect(seen).toEqual([urgent.id, ...ids])
})

test('rejects invalid pagination input and handles the exact end of a page', async () => {
  const { db, app } = setup()
  for (const bad of ['limit=0', 'limit=101', 'limit=2.5', 'cursor=garbage', 'cursor=e30']) {
    expect((await app.inject().get('/api/tickets?' + bad)).statusCode).toBe(400)
  }
  insertTicket(db, data)
  const result = await app.inject().get('/api/tickets?limit=1')
  expect(result.json().next_cursor).toBeNull()
})

test('rejects malformed email addresses and accepts ordinary subdomains and plus addressing', async () => {
  const { app } = setup()
  for (const email of [
    'a@b..com',
    'a@-domain.example',
    'a@bad_domain.example',
    '.a@b.org',
    'a..b@c.org',
  ]) {
    const res = await app
      .inject()
      .post('/api/tickets')
      .payload({ ...data, customer_email: email })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.fields.customer_email).toContain('email')
  }
  const valid = 'alex+help@eu.studio.example'
  const res = await app
    .inject()
    .post('/api/tickets')
    .payload({ ...data, customer_email: valid })
  expect(res.statusCode).toBe(201)
  expect(res.json().customer_email).toBe(valid)
})

test('schema errors identify the field that needs correction', async () => {
  const { app } = setup()
  for (const [field, value] of Object.entries({
    customer_email: undefined,
    subject: 42,
    tags: [true],
    status: 'closed',
  })) {
    const res = await app
      .inject()
      .post('/api/tickets')
      .payload({ ...data, [field]: value })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.fields[field]).toBeTruthy()
    expect(res.json().error.message).toContain(field)
  }
})

test('wrong content type and malformed JSON produce distinct errors', async () => {
  const { app } = setup()
  const plain = await app
    .inject()
    .post('/api/tickets')
    .headers({ 'content-type': 'text/plain' })
    .payload('{}')
  expect(plain.statusCode).toBe(415)
  expect(plain.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  const broken = await app
    .inject()
    .post('/api/tickets')
    .headers({ 'content-type': 'application/json' })
    .payload('{')
  expect(broken.statusCode).toBe(400)
  expect(broken.json().error.code).toBe('INVALID_JSON')
})

test('bad priority and tag types produce actionable PATCH errors without changing the ticket', async () => {
  const { app, db } = setup()
  const original = insertTicket(db, data)
  const url = '/api/tickets/' + original.id
  for (const [field, value] of Object.entries({ priority: 'critical', tags: null, status: 42 })) {
    const res = await app
      .inject()
      .patch(url)
      .payload({ [field]: value })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.fields[field]).toBeTruthy()
  }
  expect((await app.inject().get(url)).json()).toEqual(original)
})

test('an agent can correct priority, resolve a ticket and reopen it without losing the correction', async () => {
  const { app } = setup()
  const created = await app.inject().post('/api/tickets').payload({
    customer_email: 'sam@studio.example',
    subject: 'Billing question',
    body: 'I think I was charged twice for my subscription.',
  })
  expect(created.statusCode).toBe(201)
  expect(created.json()).toMatchObject({ status: 'open', priority: 'urgent' })
  const url = created.headers.location!
  const active = '/api/tickets?status=active&q=billing%20subscription'

  // The agent confirms one entry is a pending hold and corrects the priority.
  const corrected = await app
    .inject()
    .patch(url)
    .payload({ priority: 'medium', tags: ['billing'] })
  expect(corrected.statusCode).toBe(200)
  const resolved = await app.inject().patch(url).payload({ status: 'resolved' })
  expect(resolved.statusCode).toBe(200)
  expect((await app.inject().get(active)).json().tickets).toEqual([])

  const reopened = await app.inject().patch(url).payload({ status: 'open' })
  expect(reopened.statusCode).toBe(200)
  expect((await app.inject().get(active)).json().tickets).toMatchObject([
    { id: created.json().id, priority: 'medium', status: 'open' },
  ])
  expect((await app.inject().get(url)).json().tags).toEqual(['billing'])
})
