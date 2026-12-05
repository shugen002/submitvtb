import type { Env } from './env'
import { ApiError } from './util'

interface SiteVerifyResponse {
  success: boolean
  'error-codes'?: string[]
}

/**
 * Cloudflare Turnstile. With no secret configured (local dev) verification is
 * skipped; the official test secret always succeeds on Cloudflare's side.
 */
export async function verifyTurnstile(env: Env, token: string | undefined, ip: string): Promise<void> {
  const secret = (env.TURNSTILE_SECRET ?? '').trim()
  if (!secret) return
  if (!token) throw new ApiError(400, 'turnstile_required', '缺少人机验证令牌 / missing Turnstile token')

  const body = new FormData()
  body.set('secret', secret)
  body.set('response', token)
  if (ip && ip !== 'unknown') body.set('remoteip', ip)

  let result: SiteVerifyResponse
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    })
    result = (await response.json()) as SiteVerifyResponse
  } catch (error) {
    throw new ApiError(502, 'turnstile_unavailable', `人机验证服务不可用 / Turnstile unreachable: ${String(error)}`)
  }

  if (!result.success) {
    throw new ApiError(400, 'turnstile_failed', '人机验证失败 / Turnstile verification failed', result['error-codes'])
  }
}
