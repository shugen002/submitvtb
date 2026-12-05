export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api'

const BASE = API_BASE

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = 'unknown',
    readonly details: unknown = null,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  })

  const text = await response.text()
  const data = text ? (JSON.parse(text) as unknown) : null

  if (!response.ok) {
    const payload = data as { error?: { message?: string; code?: string; details?: unknown } } | null
    throw new ApiError(
      payload?.error?.message ?? `HTTP ${response.status}`,
      response.status,
      payload?.error?.code ?? 'unknown',
      payload?.error?.details ?? null,
    )
  }

  return data as T
}
