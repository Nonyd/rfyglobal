import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * The link in a donor's receipts for seeing or stopping their monthly or annual gift. Donors have no account, so the
 * link itself is the proof: the gift's id with a signature nobody else can make.
 */
const sign = (id: string, secret: string) => createHmac('sha256', `manage-gift:${secret}`).update(id).digest('base64url')

export function manageToken(subscriptionId: string, secret: string): string {
  return `${subscriptionId}.${sign(subscriptionId, secret)}`
}

/** The gift's id, or null when the link was changed or made up. */
export function readManageToken(token: string, secret: string): string | null {
  const [id, signature, ...rest] = token.split('.')
  if (!secret || !id || !signature || rest.length || !/^[a-z0-9]{10,40}$/i.test(id)) return null
  const expected = Buffer.from(sign(id, secret))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null
}
