import { createHmac, timingSafeEqual } from 'node:crypto'

/** `X-SonsHub-Signature: t=<seconds>,v1=<HMAC-SHA256 of "t.body">`, at most 5 minutes old. */
export function isSignedByHub(rawBody: string, header: string | null, secret: string, now = Date.now()): boolean {
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? '') ?? []
  if (!secret || !t || !v1 || Math.abs(now / 1000 - Number(t)) > 300) return false
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest()
  return timingSafeEqual(Buffer.from(v1, 'hex'), expected)
}
