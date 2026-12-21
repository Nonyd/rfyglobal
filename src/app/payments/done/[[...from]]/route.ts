import { FRAME_DONE } from '@/lib/payments/inline'

export const dynamic = 'force-dynamic'

/**
 * Where RollaPay's page lands after paying inside our pay panel: it tells the panel to check. Nothing is settled
 * here. Opened on its own (a bank's page that left the frame), it goes to the page that checks the payment.
 */
export async function GET(request: Request, props: { params: Promise<{ from?: string[] }> }) {
  const params = await props.params
  const [kind, slug = ''] = params.from ?? []
  const page = kind === 'events' && /^[\w-]+$/.test(slug) ? `/events/${slug}/verify` : '/partner/verify'
  const reference = (new URL(request.url).searchParams.get('reference') ?? '').replace(/[^\w-]/g, '').slice(0, 80)
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Finishing payment</title><body style="font:16px system-ui;text-align:center;padding:48px 16px">Finishing your payment…<script>if(window.parent!==window)window.parent.postMessage(${JSON.stringify(FRAME_DONE)},window.location.origin);else window.location.replace(${JSON.stringify(`${page}?reference=${reference}`)});</script></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )
}
