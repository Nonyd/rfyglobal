'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'

export function CancelGiftButton({ token }: { token: string }) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  const cancel = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/payments/recurring/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

  const button = 'px-6 py-3 font-body text-sm border transition-colors disabled:opacity-50'
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={`${button} border-crimson text-crimson hover:bg-crimson hover:text-white`}>
        Cancel this gift
      </button>
    )
  }
  return (
    <div>
      <p className="mb-4 font-body text-sm text-text-primary">Stop this gift now? Your card won&apos;t be charged again.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void cancel()} className={`${button} border-crimson bg-crimson text-white`}>
          {busy ? 'Cancelling…' : 'Yes, cancel it'}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className={`${button} border-theme text-text-primary`}>
          Keep giving
        </button>
      </div>
    </div>
  )
}
