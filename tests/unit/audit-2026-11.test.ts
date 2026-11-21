import { afterEach, describe, expect, it, vi } from 'vitest'

// Sicherheitsprüfung November 2026 (docs/AUDIT-2026-11.md): Funde, die sich an reiner Logik zeigen lassen.
// Jeder Test beginnt mit einer Gegenprobe (der erlaubte Fall geht durch) und scheitert erst an der Zeile,
// die den Fund zeigt. Mit der Behebung werden sie grün und bleiben als Regressionstests.

let forwardedFor: string | null = null
vi.mock('next/headers', () => ({
  headers: async () => new Headers(forwardedFor === null ? {} : { 'x-forwarded-for': forwardedFor })
}))
vi.mock('../../app/lib/prisma', () => ({ prisma: {} }))

const { clientIp, reserveRules } = await import('../../app/lib/throttle')
const { ipHash } = await import('../../app/lib/booking-tokens')
const { normalizeEmail } = await import('../../app/lib/form')

afterEach(() => {
  vi.unstubAllEnvs()
  forwardedFor = null
})

async function visitor(address: string): Promise<string> {
  vi.stubEnv('TRUST_PROXY_HOPS', '1')
  forwardedFor = address
  return clientIp()
}

describe('Audit 2026-11', () => {
  it('S-02 Drosselung: ein IPv6-/64 zählt als ein Besucher (Reservieren und „höchstens 3 unbestätigte je Anschluss“)', async () => {
    // Gegenprobe: Zwei verschiedene IPv4-Adressen und zwei verschiedene /64 sind verschiedene Besucher.
    expect(await visitor('203.0.113.7')).not.toBe(await visitor('203.0.113.8'))
    expect(await visitor('2001:db8:1:2::1')).not.toBe(await visitor('2001:db8:1:3::1'))

    // Fund: Ein Anschluss hat ein ganzes /64 (2^64 Adressen). Jede davon bekommt heute eigene Zähler -
    // sowohl in der Drosselung (10 Reservierungen je Stunde) als auch bei der Obergrenze unbestätigter
    // Reservierungen je Event (pendingIpHash).
    const first = await visitor('2001:db8:1:2:aaaa:bbbb:cccc:1')
    const second = await visitor('2001:db8:1:2:1111:2222:3333:2')
    expect(reserveRules(first, 'a@example.org')[0].identifier).toBe(reserveRules(second, 'a@example.org')[0].identifier)
    expect(ipHash(first)).toBe(ipHash(second))
  })

  it('S-07 E-Mail-Adresse: andere Schreibweisen derselben Adresse werden abgelehnt (eine Buchung und 5 Versuche je Adresse)', () => {
    // Gegenprobe: Eine gewöhnliche Adresse geht durch, Groß-/Kleinschreibung und Leerraum außen sind egal.
    expect(normalizeEmail(' Anna@Example.org ')).toBe('anna@example.org')

    // Fund: Diese Schreibweisen stellt nodemailer alle an anna@example.org zu (addressparser), für
    // „eine Buchung pro Adresse“, die Drosselung je Adresse und die Suche in auskunft.js sind es aber
    // fünf verschiedene Adressen.
    for (const spelling of ['<anna@example.org>', '(x)anna@example.org', 'anna@example.org;', 'x,anna@example.org', 'x;anna@example.org']) {
      expect(normalizeEmail(spelling), spelling).toBeNull()
    }
  })
})
