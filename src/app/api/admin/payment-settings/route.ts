import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { canAccess } from '@/lib/permissions'
import { getPaymentSettings, savePaymentSettings } from '@/lib/payment-settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!canAccess(session.user.role, 'integrations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const settings = await getPaymentSettings()
    return NextResponse.json(settings)
  } catch {
    return NextResponse.json({ usdEnabled: false })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!canAccess(session.user.role, 'integrations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = (await req.json()) as Partial<{ usdEnabled: boolean; rollapayEnabled: boolean }>
    await savePaymentSettings(body)

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Save failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
