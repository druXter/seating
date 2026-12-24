// app/lib/events/my-links.ts
import { after } from 'next/server'
import { hasManageLink, manageUrl, sendMyLinksMail, type MyLink } from '../booking-mail'
import { prisma } from '../prisma'
import { formatRange } from '../timezone'

/** Mehr Buchungen stehen nie in einer Mail (die nächsten zuerst). */
const MAX_LINKS = 20

/**
 * Verwaltungslinks zu allen kommenden Buchungen, Angeboten und bestätigten Wartelisten-Einträgen einer Adresse.
 * Unbestätigtes fehlt - dafür gibt es die Bestätigungsmail. Die Links werden nicht erneuert.
 */
export async function myLinksFor(email: string, now = new Date()): Promise<MyLink[]> {
  const bookings = await prisma.booking.findMany({
    where: {
      email,
      status: { in: ['CONFIRMED', 'OFFERED', 'WAITLISTED'] },
      event: { status: { in: ['OPEN', 'CLOSED'] }, endsAt: { gt: now } }
    },
    include: { event: true },
    orderBy: { event: { startsAt: 'asc' } }
  })
  return bookings.filter(hasManageLink).slice(0, MAX_LINKS).map(booking => ({
    title: booking.event.title,
    when: formatRange(booking.event.startsAt, booking.event.endsAt, booking.event.timezone),
    waiting: booking.status === 'WAITLISTED',
    link: manageUrl(booking)
  }))
}

/** Sucht und verschickt erst nach der Antwort - sonst verriete deren Dauer, ob es zu der Adresse etwas gibt (Muster W-01). */
export function sendMyLinksLater(email: string): void {
  after(async () => {
    try {
      const links = await myLinksFor(email)
      if (links.length > 0) await sendMyLinksMail(email, links)
    } catch (error) {
      console.error('[my-links] Fehler:', error)
    }
  })
}
