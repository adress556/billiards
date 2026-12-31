import { isIP } from 'node:net'

/** The eight groups of an IPv6 address, lower case, `::` expanded, leading zeros dropped; null for anything else. */
function groups6(ip: string): string[] | null {
  if (isIP(ip) !== 6) return null
  const [head, tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const all = ip.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left
  return all.map((g) => g.replace(/^0+(?=.)/, ''))
}

const unwrap4 = (ip: string) => ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1]

/**
 * The key a connection counts against: IPv4 as it is (also when wrapped in IPv6), IPv6 by its /64 network,
 * which one household or one rented server holds whole.
 */
export function addressKey(ip: string): string {
  const v4 = unwrap4(ip)
  if (v4) return v4
  const g = groups6(ip)
  return g ? g.slice(0, 4).join(':') + '::/64' : ip
}

/**
 * The key rooms count against (MAX_ROOMS_PER_ADDRESS): like `addressKey`, but IPv6 by its /48 — a provider often hands
 * one customer a whole /48, which holds 65536 /64 networks; counted per /64 such a customer could open rooms without end.
 */
export function roomKey(ip: string): string {
  const v4 = unwrap4(ip)
  if (v4) return v4
  const g = groups6(ip)
  return g ? g.slice(0, 3).join(':') + '::/48' : ip
}

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1']

function isPrivate(ip: string): boolean {
  const v4 = unwrap4(ip) ?? (isIP(ip) === 4 ? ip : null)
  if (v4) {
    const [a, b] = v4.split('.').map(Number)
    return a === 10 || a === 127 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  const g = groups6(ip)
  if (!g) return false
  const first = parseInt(g[0]!, 16)
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || g.slice(0, 7).every((x) => x === '0') && g[7] === '1'
}

/** A reverse proxy we are willing to take the client address from: loopback, or a private network (Render, Docker, LAN). */
function trustedProxy(remote: string): boolean {
  return LOOPBACK.includes(remote) || isPrivate(remote)
}

/**
 * The player's address. Behind a reverse proxy (only with `trustProxy` on, and only for connections from a loopback or
 * private proxy address) it comes from X-Real-IP, or the first entry of X-Forwarded-For (Render and similar hosts);
 * a value that is not an address is ignored.
 */
export function clientAddress(remote: string, header: string | undefined, trustProxy: boolean, forwarded?: string): string {
  if (!trustProxy || !trustedProxy(remote)) return remote
  if (header && isIP(header.trim())) return header.trim()
  const first = forwarded?.split(',')[0]?.trim()
  if (first && isIP(first)) return first
  return remote
}
