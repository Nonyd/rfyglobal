import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { canAccess } from '@/lib/permissions'

export const runtime = 'nodejs'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ service: string }> }
) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canAccess(session.user.role, 'integrations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { service } = await params
  const { isActive } = (await req.json()) as { isActive: boolean }

  const record = await db.credential.update({
    where: { service },
    data: { isActive: Boolean(isActive) },
  })

  return NextResponse.json({ service: record.service, isActive: record.isActive })
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ service: string }> }
) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canAccess(session.user.role, 'integrations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { service } = await params
  await db.credential.deleteMany({ where: { service } })
  return NextResponse.json({ success: true })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ service: string }> }) {
  const methodOverride = req.headers.get('X-HTTP-Method-Override')
  if (methodOverride === 'DELETE') return DELETE(req, ctx)
  if (methodOverride === 'PATCH') return PATCH(req, ctx)
  return NextResponse.json({ error: 'Method not allowed' }, { status: 405 })
}
