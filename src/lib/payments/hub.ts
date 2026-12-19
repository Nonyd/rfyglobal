import { randomUUID } from 'node:crypto'
import { getSonshubPayCredentials } from '@/lib/credentials'

/**
 * SonsHub's Payment Hub (its docs/PRODUCT-API.md). It holds the gateway keys and splits each payment to Room For
 * You's bank. Naira only. Monthly and annual gifts are charged by the hub to the card used for the first one.
 */

const TIMEOUT_MS = 25_000
const baseUrl = () => (process.env.SONSHUB_PAY_URL || 'https://api.sonshubmedia.com').replace(/\/$/, '')

export type HubPayment = {
  reference: string
  orderId: string
  status: 'pending' | 'paid' | 'failed'
  amountMinor: number
  currency: string
  checkoutUrl: string | null
  /** Set when this payment belongs to a monthly or annual gift. */
  subscriptionId: string | null
}

export type HubSubscription = {
  id: string
  interval: 'monthly' | 'annual'
  status: 'pending' | 'active' | 'past_due' | 'cancelled'
  cancelReason: 'requested' | 'card_failed' | 'card_not_reusable' | 'never_started' | null
  amountMinor: number
  currency: string
  card: string | null
  nextChargeAt: string | null
}

/** Switched on in Admin → Integrations, with both keys saved. */
export async function hubIsOn(): Promise<boolean> {
  const creds = await getSonshubPayCredentials()
  return Boolean(creds?.isActive && creds.apiKey && creds.webhookSecret)
}

async function call<T = HubPayment>(path: string, body?: unknown): Promise<T> {
  const creds = await getSonshubPayCredentials()
  if (!creds?.apiKey) throw new Error('The Payment Hub is not configured')
  const res = await fetch(`${baseUrl()}/api/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${creds.apiKey}`,
      'Content-Type': 'application/json',
      ...(body ? { 'Idempotency-Key': randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const payload = (await res.json().catch(() => null)) as {
    data?: T
    error?: { code: string; message: string }
  } | null
  if (!res.ok || !payload?.data) {
    throw new Error(`Payment Hub: ${payload?.error?.code ?? res.status} ${payload?.error?.message ?? ''}`.trim())
  }
  return payload.data
}

export async function startHubPayment(input: {
  orderId: string
  amountMinor: number
  email: string
  name: string
  description: string
  returnUrl: string
  recurring?: 'monthly' | 'annual'
  metadata: Record<string, string>
}): Promise<{ reference: string; checkoutUrl: string; subscriptionId: string | null }> {
  const creds = await getSonshubPayCredentials()
  const payment = await call('payments', {
    orderId: input.orderId,
    amountMinor: input.amountMinor,
    currency: 'NGN',
    gateway: 'paystack',
    customer: { email: input.email, name: input.name },
    description: input.description,
    returnUrl: input.returnUrl,
    ...(input.recurring ? { recurring: input.recurring } : {}),
    // Where the money settles. Left out, the hub uses the split code set as this product's default.
    ...(creds?.splitCode ? { splitCode: creds.splitCode } : {}),
    metadata: input.metadata,
  })
  if (!payment.checkoutUrl) throw new Error('Payment Hub: no payment page')
  return { reference: payment.reference, checkoutUrl: payment.checkoutUrl, subscriptionId: payment.subscriptionId }
}

export const getHubSubscription = (id: string) => call<HubSubscription>(`subscriptions/${encodeURIComponent(id)}`)

/** Stops a monthly or annual gift at once. Safe to repeat. */
export const cancelHubSubscription = (id: string) => call<HubSubscription>(`subscriptions/${encodeURIComponent(id)}/cancel`, {})

export const getHubPayment = (reference: string) => call(`payments/${encodeURIComponent(reference)}`)
