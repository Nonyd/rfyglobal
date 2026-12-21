import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { forbidUnlessCanAccess } from '@/lib/admin-api-access'
import { sendDailyDevotionalEmails } from '@/lib/emails/devotional'
import { sendEventReminderEmails } from '@/lib/emails/event-reminder'

export const runtime = 'nodejs'

export async function POST(req: NextRequest, props: { params: Promise<{ type: string }> }) {
  const params = await props.params
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = await forbidUnlessCanAccess(session, 'automation')
  if (denied) return denied

  if (params.type === 'devotional') {
    const result = await sendDailyDevotionalEmails()
    return NextResponse.json({ success: true, ...result })
  }

  if (params.type === 'event-reminders') {
    const [week, day] = await Promise.all([
      sendEventReminderEmails('WEEK'),
      sendEventReminderEmails('DAY'),
    ])
    return NextResponse.json({ success: true, week, day })
  }

  return NextResponse.json({ error: 'Unknown type' }, { status: 400 })
}
