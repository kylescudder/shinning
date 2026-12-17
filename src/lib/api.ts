// The directory's calls to its own API. Errors carry the HTTP status and a
// message fit to show: the API's own `error`, or a generic one when the
// response isn't the API's JSON (a proxy or gateway error page, say).
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

export async function api<T>(
  path = '/api/projects',
  method = 'GET',
  data?: unknown
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined
    })
  } catch {
    throw new ApiError(
      0,
      'Shinning could not be reached. Check your connection and try again.'
    )
  }
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : method === 'GET'
          ? 'Unable to load your projects. Please try again.'
          : 'Unable to save your changes. Please try again.'
    throw new ApiError(response.status, message)
  }
  if (body === undefined)
    throw new ApiError(
      response.status,
      'Shinning sent an unexpected response. Please try again.'
    )
  return body as T
}
