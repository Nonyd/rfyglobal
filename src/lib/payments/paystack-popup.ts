/** Paystack's own popup over our page. Browser only. */
type Callbacks = { onSuccess: () => void; onCancel: () => void; onLoad: () => void; onError: () => void }
type PaystackWindow = Window & { PaystackPop?: new () => { resumeTransaction: (accessCode: string, callbacks: Callbacks) => unknown } }

const SCRIPT = 'https://js.paystack.co/v2/inline.js'
const WAIT_MS = 15_000

function loadScript(): Promise<void> {
  if ((window as PaystackWindow).PaystackPop) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(() => reject(new Error('Paystack took too long to load.')), WAIT_MS)
    script.src = SCRIPT
    script.onload = () => {
      clearTimeout(timer)
      resolve()
    }
    script.onerror = () => {
      clearTimeout(timer)
      script.remove()
      reject(new Error("Paystack didn't load."))
    }
    document.head.appendChild(script)
  })
}

/**
 * Opens a payment the server already started. 'finished' and 'closed' only say what the customer did: the server
 * still checks the money. If the popup can't open, the browser goes to Paystack's page instead and this never resolves.
 */
export async function openPaystack(checkoutUrl: string): Promise<'finished' | 'closed'> {
  const leave = () => {
    window.location.assign(checkoutUrl)
    return new Promise<never>(() => {})
  }
  // Paystack's page address ends with the code its popup needs.
  const accessCode = /^https:\/\/checkout\.paystack\.com\/([\w-]+)\/?$/.exec(checkoutUrl)?.[1]
  if (!accessCode) return leave()
  try {
    await loadScript()
    const Popup = (window as PaystackWindow).PaystackPop
    if (!Popup) return leave()
    return await new Promise((resolve, reject) => {
      let loaded = false
      const timer = setTimeout(() => reject(new Error("Paystack's popup took too long to open.")), WAIT_MS)
      new Popup().resumeTransaction(accessCode, {
        onLoad: () => {
          loaded = true
          clearTimeout(timer)
        },
        onSuccess: () => resolve('finished'),
        onCancel: () => {
          clearTimeout(timer)
          resolve('closed')
        },
        onError: () => {
          clearTimeout(timer)
          if (!loaded) reject(new Error("Paystack's popup couldn't open."))
        },
      })
    })
  } catch {
    return leave()
  }
}

/** Asked after the popup is closed, in case the money went through first. */
export async function paystackPaid(reference: string): Promise<boolean> {
  try {
    const res = await fetch('/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference }),
    })
    return (await res.json()).success === true
  } catch {
    return false
  }
}
