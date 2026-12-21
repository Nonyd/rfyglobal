import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { forbidUnlessCanAccess } from '@/lib/admin-api-access'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = await forbidUnlessCanAccess(session, 'study')
  if (denied) return denied
  const body = await req.json()
  const series = await db.studySeries.update({ where: { id: params.id }, data: body })
  return NextResponse.json(series)
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = await forbidUnlessCanAccess(session, 'study')
  if (denied) return denied
  await db.studySeries.delete({ where: { id: params.id } })
  return NextResponse.json({ success: true })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const methodOverride = req.headers.get('X-HTTP-Method-Override')
  if (methodOverride === 'DELETE') return DELETE(req, ctx)
  if (methodOverride === 'PATCH') return PATCH(req, ctx)
  return NextResponse.json({ error: 'Method not allowed' }, { status: 405 })
}
