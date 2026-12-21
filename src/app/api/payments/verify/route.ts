import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { paystackRequest } from '@/lib/paystack'
import { finalizePayment, type Finalized } from '@/lib/payments/finalize'
import { getHubPayment } from '@/lib/payments/hub'
import { isHubRecord, settleHubPayment } from '@/lib/payments/settle-hub'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function respond(result: Finalized) {
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  // Anyone with the reference can ask: never send the giver's details back.
  const { duplicate, message, redirectUrl } = result
  return NextResponse.json({ success: true, duplicate, message, redirectUrl })
}

export async function POST(req: NextRequest) {
  try {
    const { reference } = (await req.json()) as { reference?: string }
    if (!reference?.trim()) {
      return NextResponse.json({ error: 'Reference required' }, { status: 400 })
    }

    const known = await db.givingRecord.findUnique({ where: { reference: reference.trim() } })
    if (isHubRecord(known)) {
      const hub = await getHubPayment(known.reference)
      const result = await settleHubPayment(known, hub)
      if (result) return respond(result)
      return NextResponse.json({ success: false, error: 'Payment not successful', status: hub.status }, { status: 400 })
    }

    const response = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference.trim())}`)
    const transaction = response.data as {
      status: string
      reference: string
      amount: number
      currency: string
      customer?: { email?: string }
      metadata?: Record<string, unknown>
    }

    if (transaction.status !== 'success') {
      return NextResponse.json(
        { success: false, error: 'Payment not successful', status: transaction.status },
        { status: 400 },
      )
    }

    return respond(await finalizePayment(transaction))
  } catch (error: unknown) {
    console.error('[payments/verify POST]', error)
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Verification failed' },
      { status: 500 },
    )
  }
}
