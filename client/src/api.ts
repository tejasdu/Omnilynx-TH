import type { FieldErrors } from '../../shared/tickets'

type ApiError = { code: string; message: string; fields?: FieldErrors }

export class RequestError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: FieldErrors

  constructor(status: number, error: ApiError) {
    super(error.message)
    this.status = status
    this.code = error.code
    this.fields = error.fields ?? {}
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/tickets' + path, options)
  if (response.ok) return response.json()

  // A proxy can return an empty or non-JSON error when the API is unreachable.
  const body = await response.json().catch(() => null)
  throw new RequestError(
    response.status,
    body?.error?.code
      ? body.error
      : {
          code: 'HTTP_ERROR',
          message: `Request failed (HTTP ${response.status}).`,
        },
  )
}
