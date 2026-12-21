// No imports: the middleware uses this too.
// Cloudflare edge ranges (https://www.cloudflare.com/ips). Requests arrive
// client → Cloudflare → Apache → Next, and each hop appends to X-Forwarded-For.
const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
  '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
  '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32',
  '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
].map(parseCidr)

function ipToBigInt(ip: string): { value: bigint; bits: number } | null {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) {
    return { value: v4.split('.').reduce((acc, o) => (acc << BigInt(8)) + BigInt(Number(o)), BigInt(0)), bits: 32 }
  }
  if (!ip.includes(':')) return null
  const [head, tail = ''] = ip.split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h
  if (groups.length !== 8) return null
  return {
    value: groups.reduce((acc, g) => (acc << BigInt(16)) + BigInt(parseInt(g || '0', 16)), BigInt(0)),
    bits: 128,
  }
}

function parseCidr(cidr: string) {
  const [ip, len] = cidr.split('/')
  const parsed = ipToBigInt(ip)!
  const shift = BigInt(parsed.bits - Number(len))
  return { bits: parsed.bits, shift, prefix: parsed.value >> shift }
}

function isCloudflare(ip: string): boolean {
  const parsed = ipToBigInt(ip)
  if (!parsed) return false
  return CLOUDFLARE_RANGES.some(
    (r) => r.bits === parsed.bits && parsed.value >> r.shift === r.prefix
  )
}

/**
 * Client IP behind Cloudflare + Apache. Reads X-Forwarded-For from the right
 * (the left side is whatever the client sent) and skips Cloudflare hops, so a
 * spoofed header can't dodge the limiter — also when the origin is hit directly.
 */
export function clientIp(request: { headers: Headers }): string {
  const chain = (request.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isCloudflare(chain[i])) return chain[i]
  }
  return chain[0] ?? request.headers.get('x-real-ip') ?? 'unknown'
}
