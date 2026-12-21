const hits = new Map<string, number[]>()

/** Counts in this process, so limits still hold when Upstash is missing or down. True while under the limit. */
export function underMemoryLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  if (hits.size > 10_000) hits.clear()
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs)
  if (recent.length >= limit) return false
  hits.set(key, [...recent, now])
  return true
}
