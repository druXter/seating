// app/links-actions.ts
'use server'

import { powError } from 'suite-kit'
import { bookingAvailable } from './lib/booking-mail'
import { sendMyLinksLater } from './lib/events/my-links'
import { formString, normalizeEmail } from './lib/form'
import { clientIp, myLinksRules, reserve } from './lib/throttle'

export type MyLinksState = { error?: string; ok?: string; email?: string } | null

/** „Meine Links zuschicken“ (Startseite, Idee Q17 der Suite): gleiche Antwort, ob es zu der Adresse etwas gibt oder nicht. */
export async function requestMyLinks(_previous: MyLinksState, formData: FormData): Promise<MyLinksState> {
  if (!bookingAvailable()) return { error: 'Das geht gerade nicht.' }
  const input = formString(formData, 'email', 254)
  const email = normalizeEmail(input)
  if (!email) return { error: 'Bitte gib eine gültige E-Mail-Adresse ein.', email: input }
  const bot = powError(formData)
  if (bot) return { error: bot, email }
  if (!(await reserve(myLinksRules(await clientIp(), email)))) {
    return { error: 'Zu viele Versuche. Bitte warte eine Stunde und versuche es dann erneut.', email }
  }
  sendMyLinksLater(email)
  return { ok: `Falls es zu ${email} kommende Buchungen gibt, ist eine Mail mit deinen Links unterwegs.`, email }
}
