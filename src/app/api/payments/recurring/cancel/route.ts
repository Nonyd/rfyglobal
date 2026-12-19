import { NextRequest, NextResponse } from 'next/server'
import { cancelHubSubscription } from '@/lib/payments/hub'
import { subscriptionFromToken } from '@/lib/payments/recurring'
import { strictRatelimit } from '@/lib/ratelimit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Stops the gift named by the donor's link. The hub then tells us, which records it and emails them. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? 'anonymous'
  const { success } = await strictRatelimit.limit(`cancel-gift:${ip}`)
  if (!success) return NextResponse.json({ error: 'Too many requests. Try again in a minute.' }, { status: 429 })

  const { token } = (await req.json().catch(() => ({}))) as { token?: unknown }
  const id = typeof token === 'string' ? subscriptionFromToken(token) : null
  if (!id) return NextResponse.json({ error: "This link isn't valid." }, { status: 404 })
  try {
    await cancelHubSubscription(id)
    return NextResponse.json({ cancelled: true })
  } catch (error) {
    console.error('[payments/recurring/cancel]', error)
    return NextResponse.json({ error: "We couldn't cancel it just now. Please try again in a minute." }, { status: 502 })
  }
}
