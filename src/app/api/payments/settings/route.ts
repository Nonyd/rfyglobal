import { NextResponse } from 'next/server'
import { getPaymentSettings } from '@/lib/payment-settings'
import { hubIsOn } from '@/lib/payments/hub'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [settings, hubOn] = await Promise.all([getPaymentSettings(), hubIsOn()])
    return NextResponse.json({
      usdEnabled: settings.usdEnabled,
      rollapay: hubOn && settings.rollapayEnabled,
    })
  } catch {
    return NextResponse.json({ usdEnabled: false })
  }
}
