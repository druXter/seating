import { afterEach, it, vi } from 'vitest'
import { suiteRules } from 'suite-kit/rules'

// Gemeinsame Regeln der Suite (suite-kit/rules, docs/KONVENTIONEN.md dort): Prüfungen aus den Audits aller Tools,
// die hier gegen die EIGENEN Funktionen laufen. Kommt mit einer neuen suite-kit-Version eine Regel dazu, wird sie
// hier von selbst rot, wenn Seating sie nicht erfüllt (scripts/update-apps.mjs in suite-kit lässt diese Datei laufen).

let forwardedFor: string | null = null
vi.mock('next/headers', () => ({
  headers: async () => new Headers(forwardedFor === null ? {} : { 'x-forwarded-for': forwardedFor })
}))
vi.mock('../../app/lib/prisma', () => ({ prisma: {} }))

const { clientIp } = await import('../../app/lib/throttle')
const { normalizeEmail } = await import('../../app/lib/form')

afterEach(() => {
  vi.unstubAllEnvs()
  forwardedFor = null
})

const rules = suiteRules({
  clientIp: header => {
    vi.stubEnv('TRUST_PROXY_HOPS', '1')
    forwardedFor = header
    return clientIp()
  },
  normalizeEmail
})
for (const rule of rules) it(rule.name, rule.run)
