import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSonshubPayCredentials } from '@/lib/credentials'
import { db } from '@/lib/db'
import { createNotification } from '@/lib/notify'
import { isSignedByHub } from '@/lib/payments/hub-signature'
import { recordEndedGift, recordRenewal } from '@/lib/payments/recurring'
import { isHubRecord, recordUnregisteredPayment, settleHubPayment } from '@/lib/payments/settle-hub'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const schema = z.object({
  type: z.string(),
  data: z.object({
    payment: z.object({
      reference: z.string(),
      orderId: z.string(),
      status: z.enum(['pending', 'paid', 'failed']),
      amountMinor: z.number().int(),
      currency: z.string(),
      checkoutUrl: z.string().nullable(),
      subscriptionId: z.string().nullable().default(null),
    }),
    subscription: z
      .object({
        id: z.string(),
        interval: z.enum(['monthly', 'annual']),
        cancelReason: z.enum(['requested', 'card_failed', 'card_not_reusable', 'never_started']).nullable(),
      })
      .optional(),
    refund: z.object({ amountMinor: z.number().int(), reason: z.string() }).optional(),
  }),
})

/** The Payment Hub reports on a gift or an event fee. Anything but 2xx makes it send the message again. */
export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const creds = await getSonshubPayCredentials()
  if (!creds?.webhookSecret) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  if (!isSignedByHub(rawBody, req.headers.get('x-sonshub-signature'), creds.webhookSecret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  try {
    const { type, data } = schema.parse(JSON.parse(rawBody))
    if (type === 'subscription.cancelled' && data.subscription) {
      await recordEndedGift(data.subscription)
      return NextResponse.json({ received: true })
    }

    let record = await db.givingRecord.findUnique({ where: { reference: data.payment.reference } })
    if (!record && data.subscription) {
      // A renewal that was declined: the hub tries again, and says so if it gives up.
      if (type === 'payment.failed') return NextResponse.json({ received: true })
      if (type === 'payment.paid') record = await recordRenewal(data.payment, data.subscription.id)
    }
    if (!isHubRecord(record)) return NextResponse.json({ error: 'Unknown payment' }, { status: 404 })

    if (type === 'payment.paid' || type === 'payment.failed') {
      const result = await settleHubPayment(record, data.payment)
      if (result && !result.ok) await recordUnregisteredPayment(record, result.error)
    } else if (type === 'refund.completed' && data.refund) {
      await createNotification(
        'partner',
        `Refunded ${data.payment.currency} ${(data.refund.amountMinor / 100).toLocaleString()} on ${record.reference}: ${data.refund.reason}`,
        { title: 'Payment Refunded' },
      )
    }
    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('[webhooks/sonshub-pay]', error)
    return NextResponse.json({ error: 'Try again later' }, { status: 500 })
  }
}
