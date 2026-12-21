type Meta = Record<string, unknown>

/** What a payment was for. Our own record decides; the gateway's copy only counts when we have none. */
export function givingTypeOf(recordMeta: Meta, gatewayMeta: Meta): string {
  for (const value of [recordMeta.givingType, recordMeta.type, gatewayMeta.type, gatewayMeta.givingType]) {
    if (typeof value === 'string' && value) return value
  }
  return 'partnership'
}

/** The gateway's amount (kobo or cents) is the one our record asked for. */
export function matchesRecord(record: { amount: number; currency: string }, paid: { amount: number; currency: string }): boolean {
  return Math.round(record.amount * 100) === paid.amount && record.currency === paid.currency
}
