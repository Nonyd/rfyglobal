import type { GivingRecord, Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { createNotification } from '@/lib/notify'
import { finalizePayment, type Finalized } from '@/lib/payments/finalize'
import type { HubPayment } from '@/lib/payments/hub'

export const isHubRecord = (record: GivingRecord | null): record is GivingRecord =>
  (record?.meta as { via?: string } | null)?.via === 'hub'

/** Records what the hub says about one of our payments. Null when it isn't paid (yet). */
export async function settleHubPayment(record: GivingRecord, hub: HubPayment): Promise<Finalized | null> {
  if (hub.status === 'failed') {
    await db.givingRecord.updateMany({ where: { id: record.id, status: 'PENDING' }, data: { status: 'FAILED' } })
  }
  if (hub.status !== 'paid') return null
  if (record.status !== 'SUCCESS' && (hub.amountMinor !== Math.round(record.amount * 100) || hub.currency !== record.currency)) {
    throw new Error(`Payment ${hub.reference} doesn't match our record`)
  }
  return finalizePayment({ reference: hub.reference, amount: hub.amountMinor, currency: hub.currency })
}

/** Paid, but the registration can't be made (its form was already used or removed). The money is recorded and the team told. */
export async function recordUnregisteredPayment(record: GivingRecord, why: string): Promise<void> {
  const { count } = await db.givingRecord.updateMany({
    where: { id: record.id, status: { not: 'SUCCESS' } },
    data: { status: 'SUCCESS', meta: { ...(record.meta as object), needsAttention: why } as Prisma.InputJsonValue },
  })
  if (count) {
    const who = record.donorName || record.donorEmail || 'Someone'
    await createNotification('event_registration', `${who} paid (${record.reference}) but wasn't registered: ${why} Register or refund them.`, { title: 'Paid But Not Registered' })
  }
}
