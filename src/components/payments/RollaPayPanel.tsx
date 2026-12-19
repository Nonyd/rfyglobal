'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Loader2, X } from 'lucide-react'
import { FRAME_DONE, type TransferAccount } from '@/lib/payments/inline'
import { cn } from '@/lib/utils'

type Method = "transfer" | "card"
type Started = { reference: string; transfer?: TransferAccount; authorizationUrl?: string }

const POLL_MS = 5_000
const naira = (amount: number) => `₦${amount.toLocaleString("en-NG", { minimumFractionDigits: 2 })}`

/**
 * Paying through RollaPay without leaving the page: a one-time account number first, with RollaPay's card page
 * one tap away. Nothing here decides that money arrived: the server asks the Payment Hub.
 */
export function RollaPayPanel({
  title,
  order,
  onPaid,
  onClose,
}: {
  title: string
  /** What /api/payments/initiate needs. */
  order: Record<string, unknown> & { amount: number }
  onPaid: (reference: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [method, setMethod] = useState<Method>("transfer")
  const [started, setStarted] = useState<Partial<Record<Method, Started>>>({})
  const [error, setError] = useState<string | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [note, setNote] = useState("")
  const [checking, setChecking] = useState(false)
  const asked = useRef<Partial<Record<Method, boolean>>>({})
  const current = started[method]

  useEffect(() => {
    const el = dialog.current
    if (!el?.open) el?.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = overflow
    }
  }, [])

  const begin = useCallback(
    async (m: Method) => {
      if (asked.current[m]) return
      asked.current[m] = true
      setError(null)
      try {
        const res = await fetch("/api/payments/initiate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...order, method: m }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "")
        // The setting changed since this page was opened: only a full page is on offer.
        if (data.gateway !== "ROLLAPAY") return window.location.assign(data.authorizationUrl)
        setStarted((s) => ({ ...s, [m]: data }))
      } catch (err) {
        asked.current[m] = false
        setError((err instanceof Error && err.message) || "The payment couldn't be started. Check your connection and try again.")
      }
    },
    [order]
  )

  useEffect(() => {
    void begin(method)
  }, [begin, method])

  // Both ways stay watched: money sent to the account number counts even after switching to card.
  const references = Object.values(started).map((s) => s.reference).join(",")
  const check = useCallback(async (): Promise<boolean> => {
    for (const reference of references.split(",").filter(Boolean)) {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      }).catch(() => null)
      const answer = await res?.json().catch(() => null)
      const status = answer?.success ? "success" : answer?.status
      if (status === "success") {
        onPaid(reference)
        return true
      }
      if (status === "failed" && reference === started.card?.reference) {
        asked.current.card = false
        setStarted((s) => ({ ...s, card: undefined }))
        setFinishing(false)
        setError("The card payment didn't go through. You haven't been charged by us. Try again, or use bank transfer.")
      }
    }
    return false
  }, [references, started.card?.reference, onPaid])

  useEffect(() => {
    if (!references) return
    const look = () => document.visibilityState === "visible" && void check()
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data !== FRAME_DONE) return
      setFinishing(true)
      void check()
    }
    const timer = setInterval(look, POLL_MS)
    document.addEventListener("visibilitychange", look)
    window.addEventListener("message", onMessage)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", look)
      window.removeEventListener("message", onMessage)
    }
  }, [references, check])

  const sent = async () => {
    setChecking(true)
    setNote("")
    if (!(await check())) {
      setNote("It hasn't reached us yet. Transfers usually take a minute or two. You can close this page: we'll email you.")
    }
    setChecking(false)
  }

  const renew = () => {
    asked.current.transfer = false
    setStarted((s) => ({ ...s, transfer: undefined }))
    void begin("transfer")
  }

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={onClose}
      className="m-0 mt-auto max-h-[94dvh] w-full max-w-none overflow-y-auto border border-theme bg-bg p-0 text-text-primary backdrop:bg-black/70 sm:m-auto sm:max-w-md print:hidden"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between bg-bg px-5 pb-3 pt-4">
        <p className="font-display text-xl font-semibold">{title}</p>
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          aria-label="Close"
          className="-mr-2 flex h-11 w-11 items-center justify-center text-text-muted hover:text-text-primary"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="space-y-5 px-5 pb-6">
        <div role="group" aria-label="How to pay" className="grid grid-cols-2 gap-1 bg-surface p-1">
          {(["transfer", "card"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => {
                setError(null)
                setMethod(m)
              }}
              className={cn(
                "min-h-11 font-body text-sm font-medium transition-colors",
                method === m ? "bg-crimson text-white" : "text-text-secondary hover:text-text-primary"
              )}
            >
              {m === "transfer" ? "Bank transfer" : "Card and more"}
            </button>
          ))}
        </div>

        {error ? (
          <div role="alert" className="space-y-4">
            <p className="font-body text-sm text-text-primary">{error}</p>
            <button type="button" className="min-h-12 w-full border border-theme font-body text-sm text-text-crimson hover:border-crimson disabled:opacity-50" onClick={() => void begin(method)}>
              Try again
            </button>
          </div>
        ) : !current || (method === "card" && finishing) ? (
          <p role="status" className="flex min-h-56 items-center justify-center gap-2 font-body text-sm text-text-muted">
            <Loader2 className="h-4 w-4 animate-spin text-crimson" aria-hidden="true" />
            {current ? "Confirming your payment…" : method === "transfer" ? "Getting your account number…" : "Opening secure payment…"}
          </p>
        ) : method === "transfer" && current.transfer ? (
          <Transfer transfer={current.transfer} total={order.amount} checking={checking} note={note} onSent={() => void sent()} onRenew={renew} />
        ) : (
          <>
            <iframe
              src={current.authorizationUrl}
              title="RollaPay secure payment"
              allow="payment; clipboard-write"
              className="h-[min(66dvh,600px)] w-full border border-theme bg-white"
            />
            <p className="font-body text-xs text-text-muted">
              RollaPay may add its fee here. This page updates by itself once you&apos;ve paid.
            </p>
          </>
        )}
      </div>
    </dialog>
  )
}

function Transfer({
  transfer,
  total,
  checking,
  note,
  onSent,
  onRenew,
}: {
  transfer: TransferAccount
  total: number
  checking: boolean
  note: string
  onSent: () => void
  onRenew: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const [copied, setCopied] = useState<string | null>(null)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const left = Math.max(0, Math.floor((Date.parse(transfer.expiresAt) - now) / 1000))
  if (left === 0) {
    return (
      <div className="space-y-4">
        <p role="alert" className="font-body text-sm text-text-primary">
          This account number has expired, so don&apos;t send money to it. If you already did, keep this page open: we&apos;re still checking.
        </p>
        <button type="button" className="min-h-12 w-full bg-crimson font-body text-sm font-medium text-white hover:bg-crimson-light disabled:opacity-50" onClick={onRenew}>
          Get a new account number
        </button>
      </div>
    )
  }

  const toSend = transfer.amountMinor / 100
  const fee = transfer.amountMinor - total
  const rows: [string, string, string?][] = [
    ["Amount", naira(toSend), String(toSend)],
    ["Account number", transfer.accountNumber, transfer.accountNumber],
    ["Bank", transfer.bankName],
    ["Account name", transfer.accountName],
  ]
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      // The browser refused: the text can still be selected.
    }
  }

  return (
    <div className="space-y-4">
      <p className="font-body text-sm text-text-secondary">
        Send exactly this amount from your bank app. The account works once, for this payment only.
      </p>
      <dl className="divide-y divide-theme border border-theme">
        {rows.map(([label, value, copyable]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <dt className="font-body text-xs text-text-muted">{label}</dt>
              <dd className={cn("break-words font-body font-semibold text-text-primary", copyable ? "select-all text-xl tabular-nums" : "text-sm")}>
                {value}
              </dd>
              {label === "Amount" && fee > 0 && (
                <dd className="font-body text-xs text-text-muted">Includes {naira(fee / 100)} RollaPay fee</dd>
              )}
            </div>
            {copyable && (
              <button
                type="button"
                onClick={() => copy(copyable, label)}
                aria-label={copied === label ? `${label} copied` : `Copy ${label.toLowerCase()}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center border border-theme text-text-secondary hover:border-crimson hover:text-crimson"
              >
                {copied === label ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              </button>
            )}
          </div>
        ))}
      </dl>
      <p className="font-body text-sm text-text-muted">
        Expires in{" "}
        <span className="font-semibold tabular-nums text-text-primary">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </span>
        . This page updates by itself once the money arrives.
      </p>
      <button type="button" className="min-h-12 w-full bg-crimson font-body text-sm font-medium text-white hover:bg-crimson-light disabled:opacity-50" onClick={onSent} disabled={checking}>
        {checking ? "Checking…" : "I've sent the money"}
      </button>
      <p role="status" className="font-body text-sm text-text-secondary empty:hidden">
        {note}
      </p>
    </div>
  )
}
