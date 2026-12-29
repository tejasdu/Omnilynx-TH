import Fastify, {
  type FastifyError,
  type FastifyReply,
  type FastifySchemaValidationError,
} from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import {
  priorities,
  sortOrders,
  statuses,
  validate,
  type Filters,
  type CreateTicket,
  type TicketChanges,
} from '../shared/tickets.ts'
import { decodeCursor } from './pagination.ts'
import {
  countUrgent,
  getTicket,
  insertTicket,
  listTags,
  listTickets,
  updateTicket,
} from './repository.ts'

// Fastify checks the JSON shape before the handlers run. Shared validation
// then checks the content, such as a subject that becomes empty after trimming.
const string = { type: 'string' }
const tags = { type: 'array', items: string }
const priority = { type: 'string', enum: priorities }
const createSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['customer_email', 'subject', 'body'],
  properties: { customer_email: string, subject: string, body: string, tags },
}
const updateSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: { priority, status: { type: 'string', enum: statuses }, tags },
}
const listSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    priority,
    status: { type: 'string', enum: [...statuses, 'active'] },
    sort: { type: 'string', enum: sortOrders },
    q: { type: 'string', maxLength: 200 },
    cursor: { type: 'string', minLength: 1, maxLength: 256 },
    limit: { type: 'string', pattern: '^([1-9][0-9]?|100)$' },
  },
}

function invalid(reply: FastifyReply, message: string, fields?: Record<string, string>) {
  return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message, fields } })
}
function missing(reply: FastifyReply) {
  return reply.code(404).send({ error: { code: 'TICKET_NOT_FOUND', message: 'Ticket not found.' } })
}

function schemaError(reply: FastifyReply, issue: FastifySchemaValidationError) {
  // Missing and unexpected properties are reported on the parent object.
  // Nested errors such as /tags/0 belong to the single tags input.
  const field = String(
    issue.params.missingProperty ??
      issue.params.additionalProperty ??
      issue.instancePath.split('/')[1] ??
      '',
  )
  if (issue.keyword === 'minProperties')
    return invalid(reply, 'Supply a status, priority or tags to update.')
  if (!field) return invalid(reply, 'Send a JSON object with ticket fields.')

  let message = `Check the value of ${field}.`
  if (issue.keyword === 'required') message = `Provide ${field}.`
  else if (issue.keyword === 'additionalProperties')
    message = `Unexpected field "${field}". Remove it and try again.`
  else if (issue.keyword === 'enum' && Array.isArray(issue.params.allowedValues))
    message = `Choose a valid ${field} from ${issue.params.allowedValues.join(', ')}.`
  else if (field === 'tags') message = 'Send tags as an array of strings.'
  else if (field === 'limit') message = 'Set limit to a whole number from 1 to 100.'
  else if (field === 'q') message = 'Use a single search term or phrase up to 200 characters.'
  else if (field === 'cursor') message = 'Invalid cursor. Restart from the first page.'
  else if (issue.keyword === 'type') message = `Enter ${field} as text.`
  return invalid(reply, message, { [field]: message })
}

/** Build the ticket API around a caller-owned database. Only start.ts opens a port. */
export function buildApp(db: DatabaseSync) {
  const app = Fastify({
    bodyLimit: 128 * 1024,
    // Reject unexpected fields and wrong types so clients see invalid writes fail.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
  })
  app.removeContentTypeParser('text/plain')
  app.setErrorHandler<FastifyError>((error, _request, reply) => {
    if (error.validation?.length) return schemaError(reply, error.validation[0])
    const status = error.statusCode
    if (status === 400)
      return reply
        .code(400)
        .send({ error: { code: 'INVALID_JSON', message: 'Send a valid JSON body.' } })
    if (status === 413)
      return reply
        .code(413)
        .send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Shorten the ticket and try again.' } })
    if (status === 415)
      return reply.code(415).send({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send JSON.' } })
    console.error(error)
    return reply
      .code(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Could not process this request.' } })
  })

  app.get('/api/tags', () => listTags(db))
  app.get('/api/tickets/urgent-count', () => ({ count: countUrgent(db) }))

  type ListQuery = Filters & { cursor?: string; limit?: string }
  app.get<{ Querystring: ListQuery }>(
    '/api/tickets',
    { schema: { querystring: listSchema } },
    (request, reply) => {
      const { cursor, limit, ...filters } = request.query
      const after = cursor ? decodeCursor(cursor, filters.sort) : undefined
      if (cursor && (!after || (filters.priority && after.priority !== filters.priority))) {
        return invalid(reply, 'Invalid cursor. Restart from the first page.')
      }
      return listTickets(db, filters, after, limit ? Number(limit) : undefined)
    },
  )

  type Id = { id: string }
  app.get<{ Params: Id }>(
    '/api/tickets/:id',
    (request, reply) => getTicket(db, request.params.id) ?? missing(reply),
  )

  app.post<{ Body: CreateTicket }>(
    '/api/tickets',
    { schema: { body: createSchema } },
    (request, reply) => {
      const fields = validate(request.body)
      if (Object.keys(fields).length) return invalid(reply, 'Check the highlighted fields.', fields)
      const ticket = insertTicket(db, request.body)
      return reply
        .code(201)
        .header('Location', '/api/tickets/' + ticket.id)
        .send(ticket)
    },
  )

  app.patch<{ Params: Id; Body: TicketChanges }>(
    '/api/tickets/:id',
    { schema: { body: updateSchema } },
    (request, reply) => {
      const fields = validate(request.body)
      if (Object.keys(fields).length) return invalid(reply, 'Check the highlighted fields.', fields)
      return updateTicket(db, request.params.id, request.body) ?? missing(reply)
    },
  )
  return app
}
