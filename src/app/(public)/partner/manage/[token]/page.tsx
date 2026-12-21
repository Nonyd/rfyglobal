import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PublicPageShell } from '@/components/layout/PublicPageShell'
import { CancelGiftButton } from '@/components/partnership/CancelGiftButton'
import { getHubSubscription, type HubSubscription } from '@/lib/payments/hub'
import { subscriptionFromToken } from '@/lib/payments/recurring'

export const dynamic = 'force-dynamic'
// The address is private to one donor: keep it out of search and out of other sites' logs.
export const metadata: Metadata = { title: 'Your gift', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Africa/Lagos' })

export default async function ManageGiftPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params
  const id = subscriptionFromToken(decodeURIComponent(params.token))
  if (!id) notFound()
  let gift: HubSubscription | null = null
  try {
    gift = await getHubSubscription(id)
  } catch (error) {
    console.error('[partner/manage]', error)
  }
  const ended = gift?.status === 'cancelled'

  return (
    <PublicPageShell mainClassName="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 pb-16 pt-24">
      <div className="w-full max-w-lg">
        {!gift ? (
          <p className="text-center font-body text-text-secondary">We can&apos;t show your gift right now. Please try again in a few minutes.</p>
        ) : (
          <div className="border border-theme bg-surface p-6 sm:p-8">
            <h1 className="font-display text-3xl text-text-primary">Your {gift.interval} gift</h1>
            <p className="mt-4 font-display text-4xl text-crimson">
              {new Intl.NumberFormat('en-NG', { style: 'currency', currency: gift.currency }).format(gift.amountMinor / 100)}
            </p>
            <div className="mt-6 space-y-2 font-body text-sm text-text-secondary">
              {gift.card && <p>Card: {gift.card}</p>}
              {gift.status === 'active' && gift.nextChargeAt && <p>Next gift: {date.format(new Date(gift.nextChargeAt))}</p>}
              {gift.status === 'past_due' && <p>Your last gift didn&apos;t go through. We&apos;ll try your card again in a few days.</p>}
            </div>
            <div className="mt-8">
              {ended ? (
                <p className="font-body text-text-secondary">
                  This gift has ended, and your card won&apos;t be charged again.{' '}
                  <Link href="/partner" className="text-crimson hover:underline">
                    Give again
                  </Link>
                </p>
              ) : (
                <CancelGiftButton token={decodeURIComponent(params.token)} />
              )}
            </div>
          </div>
        )}
      </div>
    </PublicPageShell>
  )
}
