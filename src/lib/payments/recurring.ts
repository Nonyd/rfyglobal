import type { GivingRecord, Prisma } from '@prisma/client'
import { sendEmail } from '@/lib/brevo'
import { db } from '@/lib/db'
import { EMAIL_SENDERS } from '@/lib/email-senders'
import { createNotification } from '@/lib/notify'
import type { HubPayment, HubSubscription } from '@/lib/payments/hub'
import { manageToken, readManageToken } from '@/lib/payments/manage-link'

const secret = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || ''
const siteUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://rfyglobal.org').replace(/\/$/, '')

export const manageUrl = (subscriptionId: string) => `${siteUrl()}/partner/manage/${manageToken(subscriptionId, secret())}`
export const subscriptionFromToken = (token: string) => readManageToken(token, secret())

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The gift a subscription began with: it holds who the donor is and what they agreed to give. */
export function firstGift(subscriptionId: string): Promise<GivingRecord | null> {
  return db.givingRecord.findFirst({
    where: { meta: { path: ['subscriptionId'], equals: subscriptionId } },
    orderBy: { createdAt: 'asc' },
  })
}

/**
 * The hub charged the next monthly or annual gift. We didn't start that payment, so its record is made here, for the
 * amount the donor agreed to: settleHubPayment then refuses any other. Null when we don't know the gift.
 */
export async function recordRenewal(payment: HubPayment, subscriptionId: string): Promise<GivingRecord | null> {
  const first = await firstGift(subscriptionId)
  if (!first) return null
  const meta = first.meta as Record<string, unknown>
  return db.givingRecord.upsert({
    where: { reference: payment.reference },
    update: {},
    create: {
      reference: payment.reference,
      donorName: first.donorName,
      donorEmail: first.donorEmail,
      amount: first.amount,
      currency: first.currency,
      gateway: first.gateway,
      status: 'PENDING',
      meta: { via: 'hub', givingType: 'partnership', frequency: meta.frequency, subscriptionId, renewal: true } as Prisma.InputJsonValue,
    },
  })
}

/** Tells the team, and the donor, once. A message that arrives twice changes nothing. */
export async function recordEndedGift(subscription: Pick<HubSubscription, 'id' | 'cancelReason' | 'interval'>): Promise<void> {
  const first = await firstGift(subscription.id)
  if (!first) return
  const meta = (first.meta as Record<string, unknown>) ?? {}
  if (meta.endedReason) return
  await db.givingRecord.update({
    where: { id: first.id },
    data: { meta: { ...meta, endedReason: subscription.cancelReason ?? 'requested', endedAt: new Date().toISOString() } as Prisma.InputJsonValue },
  })

  const name = first.donorName?.trim() || first.donorEmail || 'A donor'
  const amount = `${first.currency} ${first.amount.toLocaleString('en-NG')}`
  const gift = `${subscription.interval} gift of ${amount}`
  const why = {
    requested: 'was cancelled',
    card_failed: 'stopped: their card was declined four times',
    card_not_reusable: "won't repeat: their card can't be charged again",
    never_started: 'never started',
  }[subscription.cancelReason ?? 'requested']
  await createNotification('partner', `${name}'s ${gift} ${why}`, { title: 'Recurring Gift Ended' })

  if (!first.donorEmail) return
  const again = `<a href="${siteUrl()}/partner">${siteUrl().replace(/^https?:\/\//, '')}/partner</a>`
  const body = {
    requested: `Your ${gift} has been cancelled. Your card won't be charged again. Thank you for everything you have given.`,
    card_failed: `We couldn't charge your card for your ${gift}, so it has stopped. If you'd like to carry on, you can set it up again with another card at ${again}.`,
    card_not_reusable: `Thank you, we received your gift. Your bank doesn't let this card be charged again, so it won't repeat. To give ${subscription.interval === 'monthly' ? 'every month' : 'every year'}, please use another card at ${again}.`,
    never_started: '',
  }[subscription.cancelReason ?? 'requested']
  if (!body) return
  await sendEmail({
    to: first.donorEmail,
    subject: subscription.cancelReason === 'requested' ? `Your ${subscription.interval} gift is cancelled` : `About your ${subscription.interval} gift to Room For You`,
    html: `<p>Hello ${escapeHtml(first.donorName?.split(' ')[0] ?? 'Friend')},</p><p>${body}</p><p>Room For You</p>`,
    fromName: EMAIL_SENDERS.partner.name,
    fromEmail: EMAIL_SENDERS.partner.email,
  })
}
