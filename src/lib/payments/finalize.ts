import type { GivingRecord, Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { sendEventRegistrationEmail } from '@/lib/emails/event-registration'
import { notifyPartnerGivingConfirmationIfNeeded } from '@/lib/emails/partner-confirmation'
import { givingTypeOf, matchesRecord } from '@/lib/payments/paid-check'
import { extractMappedEventFields } from '@/lib/event-registration-map'
import { createNotification, notifyPartnerGiftOnce } from '@/lib/notify'

/** A payment the gateway or the hub has confirmed as paid. `amount` is in kobo or cents. */
export type PaidTransaction = {
  reference: string
  amount: number
  currency: string
  customer?: { email?: string }
  metadata?: Record<string, unknown>
}

export type Finalized =
  | { ok: true; record: GivingRecord; duplicate?: boolean; message?: string; redirectUrl?: string | null }
  | { ok: false; status: number; error: string }

/**
 * Records a paid gift, or turns a paid event registration into an attendee. The payer's browser and a webhook
 * can both call this for the same payment, in any order: it happens once, and both get the full answer.
 */
export async function finalizePayment(transaction: PaidTransaction): Promise<Finalized> {
  const metaRaw = transaction.metadata ?? {}
  const prior = await db.givingRecord.findUnique({ where: { reference: transaction.reference } })
  const priorMeta = (prior?.meta as Record<string, unknown>) ?? {}
  if (prior?.status === 'SUCCESS') return alreadyDone(prior)
  if (prior && !matchesRecord(prior, transaction)) {
    return { ok: false, status: 409, error: "This payment doesn't match what was asked for. Please contact us." }
  }
  const givingType = givingTypeOf(priorMeta, metaRaw)

  const email = transaction.customer?.email ?? (metaRaw.email as string) ?? prior?.donorEmail ?? ''
  const name = (metaRaw.name as string) ?? (metaRaw.donor_name as string) ?? prior?.donorName ?? 'Anonymous'
  const paid = {
    donorName: name,
    amount: transaction.amount / 100,
    currency: transaction.currency,
    status: 'SUCCESS' as const,
  }

  if (givingType === 'event') {
    // Only from our own record: that is where the fee was checked against the event.
    const eventId = priorMeta.eventId as string | undefined
    const draftId = priorMeta.draftId as string | undefined
    if (!eventId || !draftId) return { ok: false, status: 400, error: 'Invalid event payment metadata' }

    const [event, draft, formFields] = await Promise.all([
      db.event.findUnique({ where: { id: eventId } }),
      db.eventRegistrationDraft.findFirst({ where: { id: draftId, eventId } }),
      db.eventFormField.findMany({ where: { eventId, isActive: true }, orderBy: { order: 'asc' } }),
    ])
    if (!event) return { ok: false, status: 404, error: 'Event not found' }
    const gone = 'Registration session not found or already completed.'
    if (!draft) return (await doneMeanwhile(transaction.reference)) ?? { ok: false, status: 400, error: gone }

    const fieldValues = draft.fields as Record<string, string>
    const fields = extractMappedEventFields(formFields, fieldValues)
    const attendee = fields.name || fields.email
    const meta = { ...priorMeta, givingType: 'event', eventId, paystackData: transaction } as Prisma.InputJsonValue

    const record = await db.$transaction(async (tx) => {
      // Deleting the draft is the claim: only one caller gets to register this person.
      const { count } = await tx.eventRegistrationDraft.deleteMany({ where: { id: draft.id } })
      if (count === 0) return null
      await tx.eventRegistration.upsert({
        where: { eventId_email: { eventId: event.id, email: fields.email } },
        // Already registered (say, they paid twice): keep what's there.
        update: {},
        create: {
          eventId: event.id,
          name: attendee,
          email: fields.email,
          phone: fields.phone || 'N/A',
          location: fields.location || 'N/A',
          expectations: fields.expectations,
          extraFields: fieldValues,
        },
      })
      const data = { ...paid, donorEmail: email || fields.email, meta }
      return tx.givingRecord.upsert({
        where: { reference: transaction.reference },
        create: { reference: transaction.reference, gateway: 'PAYSTACK', ...data },
        update: data,
      })
    })
    if (!record) return (await doneMeanwhile(transaction.reference)) ?? { ok: false, status: 400, error: gone }

    try {
      await sendEventRegistrationEmail({ name: attendee, email: fields.email, event })
    } catch (err) {
      console.error('[payments] event confirmation email:', err)
    }
    await createNotification('event_registration', `Paid registration for ${event.title}`)
    return { ok: true, record, ...registered(event) }
  }

  const data = { ...paid, donorEmail: email, meta: { ...priorMeta, paystackData: transaction } as Prisma.InputJsonValue }
  const record = await db.givingRecord.upsert({
    where: { reference: transaction.reference },
    create: { reference: transaction.reference, gateway: 'PAYSTACK', ...data },
    update: data,
  })
  await notifyPartnerGivingConfirmationIfNeeded(transaction.reference)
  const donor = record.donorName?.trim() || record.donorEmail?.trim() || 'Anonymous'
  await notifyPartnerGiftOnce(transaction.reference, record.amount, donor, record.currency)
  return { ok: true, record }
}

const registered = (event: { title: string; redirectUrl: string | null }) => ({
  message: `You are registered for ${event.title}!`,
  redirectUrl: event.redirectUrl ?? null,
})

/** The webhook got here first: the payer's browser still needs the event's message and link. */
async function alreadyDone(record: GivingRecord): Promise<Finalized> {
  const eventId = (record.meta as Record<string, unknown> | null)?.eventId
  const event = typeof eventId === 'string' ? await db.event.findUnique({ where: { id: eventId } }) : null
  return { ok: true, duplicate: true, record, ...(event ? registered(event) : {}) }
}

async function doneMeanwhile(reference: string): Promise<Finalized | null> {
  const record = await db.givingRecord.findUnique({ where: { reference } })
  return record?.status === 'SUCCESS' ? alreadyDone(record) : null
}
