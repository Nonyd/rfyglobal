import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getFlutterwaveCredentials, getPaystackCredentials } from '@/lib/credentials'
import { paystackRequest } from '@/lib/paystack'
import { notifyPartnerGivingConfirmationIfNeeded } from '@/lib/emails/partner-confirmation'
import { notifyPartnerGiftOnce } from '@/lib/notify'
import { finalizePayment, type Finalized } from '@/lib/payments/finalize'
import { getHubPayment } from '@/lib/payments/hub'
import { isHubRecord, settleHubPayment } from '@/lib/payments/settle-hub'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function respond(result: Finalized) {
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  const { record, duplicate, message, redirectUrl } = result
  return NextResponse.json({ success: true, record, duplicate, message, redirectUrl })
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

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const gateway = searchParams.get('gateway')
  const reference = searchParams.get('ref')
  const transactionId = searchParams.get('transaction_id')

  if (!gateway || !reference) {
    return NextResponse.json({ error: 'Missing parameters' }, { status: 400 })
  }

  const record = await db.givingRecord.findUnique({ where: { reference } })
  if (!record) return NextResponse.json({ error: 'Record not found' }, { status: 404 })

  if (record.status === 'SUCCESS') {
    return NextResponse.json({ status: 'success', reference })
  }

  try {
    let verified = false

    if (gateway === 'PAYSTACK') {
      const creds = await getPaystackCredentials()
      if (!creds?.secretKey) return NextResponse.json({ status: 'error', reference }, { status: 503 })
      const res = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
        headers: { Authorization: `Bearer ${creds.secretKey}` },
      })
      const data = await res.json()
      verified = data.data?.status === 'success'
      if (verified) {
        await db.givingRecord.update({
          where: { reference },
          data: {
            status: 'SUCCESS',
            meta: { ...(record.meta as object), paystackData: data.data },
          },
        })
        await notifyPartnerGivingConfirmationIfNeeded(reference)
        const gift = await db.givingRecord.findUnique({ where: { reference } })
        if (gift) {
          const donor =
            gift.donorName?.trim() || gift.donorEmail?.trim() || 'Anonymous'
          await notifyPartnerGiftOnce(reference, gift.amount, donor, gift.currency)
        }
      }
    } else if (gateway === 'FLUTTERWAVE') {
      if (!transactionId) {
        if (record.status === 'PENDING') {
          return NextResponse.json({ status: 'pending', reference })
        }
      } else {
        const creds = await getFlutterwaveCredentials()
        if (!creds?.secretKey) {
          return NextResponse.json({ status: 'error', reference }, { status: 503 })
        }
        const res = await fetch(`https://api.flutterwave.com/v3/transactions/${transactionId}/verify`, {
          headers: { Authorization: `Bearer ${creds.secretKey}` },
        })
        const data = await res.json()
        verified =
          data.data?.status === 'successful' && data.data?.tx_ref === reference
        if (verified) {
          await db.givingRecord.update({
            where: { reference },
            data: {
              status: 'SUCCESS',
              meta: { ...(record.meta as object), flwData: data.data },
            },
          })
          await notifyPartnerGivingConfirmationIfNeeded(reference)
          const gift = await db.givingRecord.findUnique({ where: { reference } })
          if (gift) {
            const donor =
              gift.donorName?.trim() || gift.donorEmail?.trim() || 'Anonymous'
            await notifyPartnerGiftOnce(reference, gift.amount, donor, gift.currency)
          }
        }
      }
    } else if (gateway === 'PAYAZA') {
      if (record.status === 'PENDING') {
        return NextResponse.json({ status: 'pending', reference })
      }
      verified = false
    }

    if (!verified) {
      await db.givingRecord.update({ where: { reference }, data: { status: 'FAILED' } })
    }

    return NextResponse.json({ status: verified ? 'success' : 'failed', reference })
  } catch {
    return NextResponse.json({ status: 'error', reference }, { status: 500 })
  }
}
