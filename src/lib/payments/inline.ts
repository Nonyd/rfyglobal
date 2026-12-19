/** A one-time account. It takes `amountMinor` only, which can include RollaPay's fee. Safe to import in the browser. */
export type TransferAccount = {
  accountNumber: string
  bankName: string
  accountName: string
  amountMinor: number
  expiresAt: string
}

/** What /payments/done tells the pay panel around it. */
export const FRAME_DONE = 'rfy.payment-finished'
