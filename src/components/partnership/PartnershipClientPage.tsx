'use client'

import { useCallback, useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import type { LucideIcon } from 'lucide-react'
import { BookOpen, Check, Copy, Globe, Landmark } from 'lucide-react'
import { cn } from '@/lib/utils'
import { RollaPayPanel } from '@/components/payments/RollaPayPanel'
import { openPaystack, paystackPaid } from '@/lib/payments/paystack-popup'

type Frequency = 'ONE_TIME' | 'MONTHLY' | 'ANNUAL'
type BankDetails = {
  bankName?: string
  accountName?: string
  accountNumber?: string
  contactEmail?: string
} | null

const PRESET_AMOUNTS_NGN = [1000, 2500, 5000, 10000, 25000, 50000]
const PRESET_AMOUNTS_USD = [5, 10, 25, 50, 100, 250]

function firstApiError(error: unknown): string {
  if (!error || typeof error !== 'object') return 'Failed to initialize payment'
  const e = error as { formErrors?: string[]; fieldErrors?: Record<string, string[]> }
  if (e.formErrors?.length) return e.formErrors[0]
  const firstField = Object.values(e.fieldErrors ?? {})[0]
  if (firstField?.length) return firstField[0]
  return 'Failed to initialize payment'
}

export function PartnershipClientPage({
  content,
  onlineGiving,
  recurringGiving,
  dollarGiving,
  bankDetails,
  minimumAmount,
  isTestMode,
}: {
  content: Record<string, string>
  onlineGiving: boolean
  recurringGiving: boolean
  /** Paystack directly only: the Payment Hub takes naira. */
  dollarGiving: boolean
  bankDetails: BankDetails
  minimumAmount: number
  isTestMode: boolean
}) {
  const [frequency, setFrequency] = useState<Frequency>('ONE_TIME')
  const [currency, setCurrency] = useState<'NGN' | 'USD'>('NGN')
  const [amount, setAmount] = useState<number>(5000)
  const [customAmount, setCustomAmount] = useState('')
  const [donorName, setDonorName] = useState('')
  const [donorEmail, setDonorEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [paystackUsdEnabled, setPaystackUsdEnabled] = useState(false)
  const [rollapay, setRollapay] = useState(false)
  const [order, setOrder] = useState<(Record<string, unknown> & { amount: number }) | null>(null)
  const closePanel = useCallback(() => setOrder(null), [])
  const paid = useCallback((reference: string) => {
    window.location.href = `/partner/verify?reference=${encodeURIComponent(reference)}`
  }, [])
  const inline = rollapay && currency === 'NGN' && frequency === 'ONE_TIME'

  useEffect(() => {
    fetch('/api/payments/settings')
      .then((r) => r.json())
      .then((data: { usdEnabled?: boolean; rollapay?: boolean }) => {
        setRollapay(data.rollapay === true)
        setPaystackUsdEnabled(dollarGiving && data.usdEnabled === true)
      })
      .catch(() => {})
  }, [dollarGiving])

  useEffect(() => {
    if (!paystackUsdEnabled && currency === 'USD') {
      setCurrency('NGN')
      setAmount(5000)
      setCustomAmount('')
    }
  }, [paystackUsdEnabled, currency])

  const presetList = currency === 'NGN' ? PRESET_AMOUNTS_NGN : PRESET_AMOUNTS_USD
  const activeAmount = customAmount ? parseFloat(customAmount) : amount

  const handleGive = async () => {
    if (!donorName.trim()) {
      toast.error('Please enter your name')
      return
    }
    if (!donorEmail.trim()) {
      toast.error('Please enter your email')
      return
    }
    const minOk =
      currency === 'USD'
        ? activeAmount >= 1
        : activeAmount >= minimumAmount
    if (!activeAmount || Number.isNaN(activeAmount) || !minOk) {
      toast.error(
        currency === 'USD'
          ? 'Minimum gift is $1'
          : `Minimum gift is ₦${minimumAmount.toLocaleString()}`
      )
      return
    }
    if (!onlineGiving) {
      toast.error('Online giving is currently unavailable')
      return
    }
    setLoading(true)
    try {
      const freqMap: Record<Frequency, 'one_time' | 'monthly' | 'annual'> = {
        ONE_TIME: 'one_time',
        MONTHLY: 'monthly',
        ANNUAL: 'annual',
      }
      const smallest = Math.round(activeAmount * 100)
      const gift = {
        email: donorEmail.trim(),
        name: donorName.trim(),
        amount: smallest,
        currency,
        frequency: freqMap[frequency],
        type: 'partnership',
        callbackUrl: `${window.location.origin}/partner/verify`,
      }
      if (inline) return setOrder(gift)
      const res = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gift),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : firstApiError(data.error))
      // The setting changed since this page was opened: RollaPay is always paid in the panel, never on its own page.
      if (data.gateway === 'ROLLAPAY') return setOrder(gift)
      if (!data.authorizationUrl) return
      const outcome = await openPaystack(data.authorizationUrl as string)
      if (outcome === 'finished' || (await paystackPaid(data.reference))) paid(data.reference)
      else toast("No payment has reached us yet. If you've already paid, we'll email you.")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  const copyAccountNumber = () => {
    void navigator.clipboard.writeText(
      bankDetails?.accountNumber ?? content['partnership.bank.accountNumber']
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="pt-24">
      {isTestMode ? (
        <div className="border border-yellow-500/30 bg-yellow-500/10 px-6 py-3 text-center">
          <p className="font-body text-sm text-yellow-600">
            Payment gateways are in <strong>TEST MODE</strong> — no real charges will be made. Admin: switch to Live mode in Integrations when ready.
          </p>
        </div>
      ) : null}
      <section className="mx-auto max-w-4xl px-6 py-20 text-center">
        <p className="mb-6 font-body text-[10px] uppercase tracking-[0.35em] text-crimson">Partner With Us</p>
        <h1 className="mb-6 font-display text-5xl leading-none text-text-primary lg:text-7xl">
          {content['partnership.hero.headline']}
        </h1>
        <p className="mx-auto mb-10 max-w-2xl font-body text-lg leading-relaxed text-text-secondary">
          {content['partnership.hero.subtext']}
        </p>
        <p className="font-display text-xl italic text-crimson max-w-xl mx-auto whitespace-pre-line">
          {content['partnership.hero.scripture']}
        </p>
        <div className="h-px bg-gradient-to-r from-transparent via-crimson/40 to-transparent mt-12" />
      </section>

      <section className="max-w-2xl mx-auto px-6 pb-20">
        <div className="rfy-card p-8 text-center">
          <h2 className="mb-6 font-display text-2xl text-text-primary">Account Details</h2>
          <div className="mx-auto mb-8 max-w-sm space-y-4 text-left">
            <div
              className="flex justify-between py-3 border-b"
              style={{ borderColor: 'rgba(255,255,255,0.08)' }}
            >
              <span className="font-body text-sm text-text-muted">Bank</span>
              <span className="font-body text-sm text-text-primary">
                {bankDetails?.bankName ?? content['partnership.bank.bankName']}
              </span>
            </div>
            <div
              className="flex justify-between py-3 border-b"
              style={{ borderColor: 'rgba(255,255,255,0.08)' }}
            >
              <span className="font-body text-sm text-text-muted">Account Name</span>
              <span className="font-body text-sm text-text-primary">
                {bankDetails?.accountName ?? content['partnership.bank.accountName']}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="font-body text-sm text-text-muted">Account Number</span>
              <div className="flex items-center gap-2">
                <span className="text-crimson font-mono text-sm">
                  {bankDetails?.accountNumber ?? content['partnership.bank.accountNumber']}
                </span>
                <button
                  type="button"
                  onClick={copyAccountNumber}
                  className="p-1.5 text-text-muted transition-colors hover:text-crimson"
                  aria-label="Copy account number"
                >
                  {copied ? <Check size={14} className="text-crimson" /> : <Copy size={14} />}
                </button>
              </div>
            </div>
          </div>
          <p className="font-body text-sm leading-relaxed text-text-muted">
            After your transfer, please send your name and amount to{' '}
            <a
              href={`mailto:${bankDetails?.contactEmail ?? content['partnership.bank.contactEmail']}`}
              className="text-crimson hover:underline"
            >
              {bankDetails?.contactEmail ?? content['partnership.bank.contactEmail']}
            </a>{' '}
            so we can acknowledge your gift.
          </p>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-6 pb-20">
        <div className="h-px bg-gradient-to-r from-transparent via-crimson/30 to-transparent mb-16" />
        <h2 className="mb-12 text-center font-display text-3xl text-text-primary">Give Now</h2>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          <div className="space-y-8">
            <div>
              <p className="mb-3 font-body text-xs uppercase tracking-widest text-text-muted">Currency</p>
              <div className="flex">
                <button
                  type="button"
                  onClick={() => {
                    setCurrency('NGN')
                    setAmount(5000)
                    setCustomAmount('')
                  }}
                  className={cn(
                    'flex-1 py-3 text-sm font-body tracking-wide border transition-all',
                    currency === 'NGN'
                      ? 'border-crimson bg-crimson text-white'
                      : 'border-theme text-text-secondary hover:border-crimson/40 hover:text-text-primary'
                  )}
                >
                  ₦ Naira
                </button>
                {paystackUsdEnabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrency('USD')
                      setAmount(25)
                      setCustomAmount('')
                    }}
                    className={cn(
                      'flex-1 py-3 text-sm font-body tracking-wide border transition-all',
                      currency === 'USD'
                        ? 'border-crimson bg-crimson text-white'
                        : 'border-theme text-text-secondary hover:border-crimson/40 hover:text-text-primary'
                    )}
                  >
                    $ Dollar
                  </button>
                ) : null}
              </div>
            </div>

            <div>
              <p className="mb-3 font-body text-xs uppercase tracking-widest text-text-muted">Giving Frequency</p>
              <div className="flex">
                {((recurringGiving ? ['ONE_TIME', 'MONTHLY', 'ANNUAL'] : ['ONE_TIME']) as Frequency[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFrequency(f)}
                    className={cn(
                      'flex-1 py-3 text-sm font-body tracking-wide border transition-all',
                      frequency === f
                        ? 'border-crimson bg-crimson text-white'
                        : 'border-theme text-text-secondary hover:border-crimson/40 hover:text-text-primary'
                    )}
                  >
                    {f === 'ONE_TIME' ? 'One-Time' : f === 'MONTHLY' ? 'Monthly' : 'Annual'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-3 font-body text-xs uppercase tracking-widest text-text-muted">Select Amount</p>
              <div className="grid grid-cols-3 gap-2">
                {presetList.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => {
                      setAmount(a)
                      setCustomAmount('')
                    }}
                    className={cn(
                      'py-3 text-sm font-body border transition-all',
                      amount === a && !customAmount
                        ? 'border-crimson bg-crimson text-white'
                        : 'border-theme text-text-secondary hover:border-crimson/40 hover:text-text-primary'
                    )}
                  >
                    {currency === 'NGN' ? '₦' : '$'}
                    {a.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-3 font-body text-xs uppercase tracking-widest text-text-muted">Or Enter Amount</p>
              <div className="flex items-center border border-theme transition-colors focus-within:border-crimson">
                <span className="border-r border-theme px-4 py-3 font-body text-crimson">
                  {currency === 'NGN' ? '₦' : '$'}
                </span>
                <input
                  type="number"
                  value={customAmount}
                  onChange={(e) => {
                    setCustomAmount(e.target.value)
                    setAmount(0)
                  }}
                  placeholder="Enter amount"
                  className="flex-1 bg-transparent px-4 py-3 font-body text-text-primary placeholder:text-text-muted/60 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <label className="mb-2 block font-body text-xs uppercase tracking-widest text-text-muted">
                Full Name
              </label>
              <input
                value={donorName}
                onChange={(e) => setDonorName(e.target.value)}
                placeholder="Your full name"
                className="w-full border border-theme bg-surface px-4 py-3 font-body text-text-primary transition-colors placeholder:text-text-muted/70 focus:border-crimson focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-2 block font-body text-xs uppercase tracking-widest text-text-muted">
                Email Address
              </label>
              <input
                type="email"
                value={donorEmail}
                onChange={(e) => setDonorEmail(e.target.value)}
                placeholder="your@email.com"
                className="w-full border border-theme bg-surface px-4 py-3 font-body text-text-primary transition-colors placeholder:text-text-muted/70 focus:border-crimson focus:outline-none"
              />
            </div>

            <p className="font-body text-xs text-text-muted">
              {frequency === 'ONE_TIME'
                ? inline
                  ? 'Paid securely through RollaPay: bank transfer or card.'
                  : 'Paid securely through Paystack: cards, bank transfer, USSD.'
                : `We charge your card today, then the same amount on this day every ${frequency === 'MONTHLY' ? 'month' : 'year'} until you cancel. Every receipt has a link to cancel. Card only, through Paystack.`}
            </p>

            <button
              type="button"
              onClick={() => void handleGive()}
              disabled={loading}
              className="btn-crimson-solid animate-pulse-gold w-full bg-crimson py-4 font-body text-base font-medium uppercase tracking-widest transition-all duration-300 hover:bg-crimson-light disabled:opacity-50"
            >
              {loading
                ? 'Processing…'
                : `Give ${currency === 'USD' ? '$' : '₦'}${
                    currency === 'USD'
                      ? (activeAmount || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : (activeAmount || 0).toLocaleString()
                  } ${frequency === 'MONTHLY' ? '/ month' : frequency === 'ANNUAL' ? '/ year' : ''}`}
            </button>
          </div>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-6 pb-24">
        <div className="h-px bg-gradient-to-r from-transparent via-crimson/30 to-transparent mb-16" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {(
            [
              {
                Icon: Landmark,
                title: content['partnership.card1.title'],
                desc: content['partnership.card1.desc'],
              },
              {
                Icon: BookOpen,
                title: content['partnership.card2.title'],
                desc: content['partnership.card2.desc'],
              },
              {
                Icon: Globe,
                title: content['partnership.card3.title'],
                desc: content['partnership.card3.desc'],
              },
            ] satisfies { Icon: LucideIcon; title: string; desc: string }[]
          ).map(({ Icon, title, desc }) => (
            <div
              key={title}
              className="rfy-card p-6 transition-colors hover:border-crimson/35"
            >
              <div
                className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-crimson/30 bg-crimson/[0.06]"
                aria-hidden
              >
                <Icon className="h-5 w-5 text-crimson" strokeWidth={1.35} />
              </div>
              <h3 className="mb-2 font-display text-lg text-text-primary">{title}</h3>
              <p className="font-body text-sm leading-relaxed text-text-secondary">{desc}</p>
            </div>
          ))}
        </div>
      </section>
      {order && <RollaPayPanel title="Your gift" order={order} onPaid={paid} onClose={closePanel} />}
    </div>
  )
}
