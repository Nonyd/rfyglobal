import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { PhasePaystackInitiateSchema } from '@/lib/validations/payment'
import { getMinimumGiftSettings, getPaystackCredentials } from '@/lib/credentials'
import { getPaymentSettings } from '@/lib/payment-settings'
import { paystackRequest } from '@/lib/paystack'
import { hubIsOn, startHubPayment } from '@/lib/payments/hub'
import { clientIp } from '@/lib/client-ip'
import { ratelimit } from '@/lib/ratelimit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type PaystackPlanRow = {
  plan_code: string
  amount: number
  currency: string
  interval: string
}

async function getOrCreateMonthlyPlan(amount: number, currency: string): Promise<string> {
  let page = 1
  while (page <= 20) {
    const res = await paystackRequest<PaystackPlanRow[]>(`/plan?page=${page}&perPage=100`)
    const plans = res.data
    const match = plans?.find(
      (p) => p.amount === amount && p.currency === currency && p.interval === 'monthly',
    )
    if (match) return match.plan_code
    if (!plans?.length || plans.length < 100) break
    page += 1
  }

  const planName = `RFY Monthly Partner ${currency} ${amount / 100}`
  const created = await paystackRequest<{ plan_code: string }>('/plan', {
    method: 'POST',
    body: JSON.stringify({
      name: planName,
      interval: 'monthly',
      amount,
      currency,
    }),
  })
  return created.data.plan_code
}

export async function POST(req: NextRequest) {
  // Bank transfer, a retry and then card are three starts already, so the strict limit would stop real givers.
  const { success } = await ratelimit.limit(`payment:${clientIp(req)}`)
  if (!success) {
    return NextResponse.json({ error: 'Too many tries. Please wait a minute, then try again.' }, { status: 429 })
  }

  const body = await req.json()

  const parsed = PhasePaystackInitiateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  return handlePhasePaystackInitiate(parsed.data)
}

async function handlePhasePaystackInitiate(
  input: import('@/lib/validations/payment').PhasePaystackInitiateInput,
) {
  // Dollars stay on Paystack directly.
  const viaHub = input.currency === 'NGN' && (await hubIsOn())
  const creds = await getPaystackCredentials()
  if (!viaHub && (!creds?.isActive || !creds.secretKey)) {
    return NextResponse.json({ error: 'Paystack is currently unavailable' }, { status: 503 })
  }

  const globalPayment = await getPaymentSettings()
  if (input.currency === 'USD' && !globalPayment.usdEnabled) {
    return NextResponse.json({ error: 'USD payments are not enabled.' }, { status: 400 })
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) {
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
  }

  const {
    email,
    name,
    amount,
    currency,
    frequency,
    type,
    eventId,
    draftId,
    metadata,
    callbackUrl: rawCallback,
    method,
  } = input
  // RollaPay can't charge a saved card, so monthly and annual gifts stay on Paystack.
  const gateway = viaHub && globalPayment.rollapayEnabled && frequency === 'one_time' ? 'ROLLAPAY' : 'PAYSTACK'
  const byTransfer = gateway === 'ROLLAPAY' && method === 'transfer'
  let donePath = '/payments/done'

  const settings = await getMinimumGiftSettings()
  const minimumNgnMajor = settings?.minimumGiftAmount ?? 100
  const minKobo = minimumNgnMajor * 100

  if (currency === 'NGN' && amount < Math.max(10000, minKobo)) {
    return NextResponse.json(
      { error: `Minimum amount is ₦${Math.max(100, minimumNgnMajor).toLocaleString()}` },
      { status: 400 },
    )
  }
  if (currency === 'USD' && amount < 100) {
    return NextResponse.json({ error: 'Minimum amount is $1' }, { status: 400 })
  }

  let callbackUrl = rawCallback ?? `${appUrl}/partner/verify`
  let metaPayload: Record<string, unknown> = {
    ...(metadata ?? {}),
    donor_name: name,
    name,
    type,
    frequency,
  }

  if (type === 'event') {
    if (!eventId || !draftId) {
      return NextResponse.json({ error: 'eventId and draftId are required for event payments' }, { status: 400 })
    }

    const draft = await db.eventRegistrationDraft.findFirst({
      where: { id: draftId, eventId },
    })
    if (!draft || draft.expiresAt < new Date()) {
      return NextResponse.json({ error: 'Registration session expired. Please try again.' }, { status: 400 })
    }

    const event = await db.event.findUnique({ where: { id: eventId } })
    if (!event || !event.isActive) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    const feeNgn = event.registrationFeeNgn ?? 0
    const feeUsd = event.registrationFeeUsd ?? 0
    const major = currency === 'NGN' ? feeNgn : feeUsd
    if (major == null || major <= 0) {
      return NextResponse.json({ error: 'No fee configured for this currency.' }, { status: 400 })
    }

    const expectedSmallest = Math.round(major * 100)
    if (expectedSmallest !== amount) {
      return NextResponse.json({ error: 'Amount does not match event fee.' }, { status: 400 })
    }

    const slug = event.slug ?? event.id
    callbackUrl = rawCallback ?? `${appUrl}/events/${slug}/verify`
    donePath += `/events/${slug}`

    metaPayload = {
      ...metaPayload,
      eventId,
      draftId,
    }
  }

  try {
    if (viaHub) {
      const payment = await startHubPayment({
        orderId: draftId ?? `gift-${Date.now()}`,
        gateway,
        transfer: byTransfer,
        amountMinor: amount,
        email,
        name,
        description: type === 'event' ? 'Room For You event registration' : 'Room For You partnership gift',
        returnUrl: gateway === 'ROLLAPAY' && method === 'card' ? `${appUrl}${donePath}` : callbackUrl,
        ...(type === 'partnership' && frequency !== 'one_time' ? { recurring: frequency } : {}),
        metadata: Object.fromEntries(
          Object.entries(metaPayload)
            .filter(([, v]) => v !== undefined && v !== null)
            .slice(0, 18)
            .map(([k, v]) => [k.slice(0, 60), (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 500)]),
        ),
      })
      await db.givingRecord.create({
        data: {
          reference: payment.reference,
          donorName: name,
          donorEmail: email,
          amount: amount / 100,
          currency,
          gateway,
          status: 'PENDING',
          meta: { via: 'hub', frequency, givingType: type, ...(payment.subscriptionId ? { subscriptionId: payment.subscriptionId } : {}), ...(draftId ? { draftId } : {}), ...(eventId ? { eventId } : {}) },
        },
      })
      return NextResponse.json({
        authorizationUrl: payment.checkoutUrl,
        transfer: payment.transfer,
        gateway,
        reference: payment.reference,
      })
    }

    let bodyInit: Record<string, unknown>

    if (type === 'partnership' && frequency === 'monthly') {
      const planCode = await getOrCreateMonthlyPlan(amount, currency)
      bodyInit = {
        email,
        amount,
        currency,
        plan: planCode,
        callback_url: callbackUrl,
        metadata: metaPayload,
      }
    } else if (type === 'partnership' && frequency === 'annual') {
      const plan = creds?.annualPlanCode
      if (!plan?.trim()) {
        return NextResponse.json(
          { error: 'Annual plan is not configured in Integrations.' },
          { status: 400 },
        )
      }
      bodyInit = {
        email,
        amount,
        currency,
        plan,
        callback_url: callbackUrl,
        metadata: { ...metaPayload, frequency: 'annual' },
      }
    } else {
      bodyInit = {
        email,
        amount,
        currency,
        callback_url: callbackUrl,
        metadata: { ...metaPayload, frequency: frequency === 'annual' ? 'annual' : 'one_time' },
      }
    }

    const response = await paystackRequest<{
      authorization_url: string
      reference: string
      access_code: string
    }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify(bodyInit),
    })

    const ref = response.data.reference

    await db.givingRecord.create({
      data: {
        reference: ref,
        donorName: name,
        donorEmail: email,
        amount: amount / 100,
        currency,
        gateway: 'PAYSTACK',
        status: 'PENDING',
        meta: {
          phase: 'paystack_checkout',
          frequency,
          givingType: type,
          ...(draftId ? { draftId } : {}),
          ...(eventId ? { eventId } : {}),
        },
      },
    })

    return NextResponse.json({
      authorizationUrl: response.data.authorization_url,
      reference: ref,
      accessCode: response.data.access_code,
    })
  } catch (err: unknown) {
    console.error('[payments/initiate phase]', err)
    // The real reason is for the log. Never answer 502 or 504: Cloudflare swaps those for its own page.
    return NextResponse.json(
      {
        error: byTransfer
          ? 'Bank transfer isn\'t available right now. Choose "Card and more", or try again in a few minutes.'
          : "The payment couldn't be started. You haven't been charged. Please try again in a minute.",
      },
      { status: 503 },
    )
  }
}
