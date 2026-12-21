import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis/cloudflare'
import { underMemoryLimit } from '@/lib/memory-limit'

function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return null
  return new Redis({ url, token })
}

let sharedRedis: Redis | null | undefined
function redis(): Redis | null {
  if (sharedRedis === undefined) sharedRedis = getRedis()
  return sharedRedis
}

let ratelimitSingleton: Ratelimit | null | undefined
function getRatelimit(): Ratelimit | null {
  if (ratelimitSingleton !== undefined) return ratelimitSingleton
  const r = redis()
  if (!r) {
    ratelimitSingleton = null
    return null
  }
  ratelimitSingleton = new Ratelimit({
    redis: r,
    limiter: Ratelimit.slidingWindow(10, '1 m'),
    analytics: true,
  })
  return ratelimitSingleton
}

let strictSingleton: Ratelimit | null | undefined
function getStrictRatelimit(): Ratelimit | null {
  if (strictSingleton !== undefined) return strictSingleton
  const r = redis()
  if (!r) {
    strictSingleton = null
    return null
  }
  strictSingleton = new Ratelimit({
    redis: r,
    limiter: Ratelimit.slidingWindow(3, '1 m'),
    analytics: true,
  })
  return strictSingleton
}

/** Upstash when it is there and answers; this process's own count always. */
async function limitBoth(bucket: string, max: number, upstash: Ratelimit | null, key: string): Promise<{ success: boolean }> {
  if (!underMemoryLimit(`${bucket}:${key}`, max, 60_000)) return { success: false }
  if (!upstash) return { success: true }
  try {
    return { success: (await upstash.limit(key)).success }
  } catch (error) {
    console.error('[ratelimit] Upstash:', error)
    return { success: true }
  }
}

export const ratelimit = { limit: (key: string) => limitBoth('normal', 10, getRatelimit(), key) }
export const strictRatelimit = { limit: (key: string) => limitBoth('strict', 3, getStrictRatelimit(), key) }
