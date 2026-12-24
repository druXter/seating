import { expect, test, type Page } from '@playwright/test'
import { BASE_URL, createAccount, login, PASSWORD, prisma, readForm, submitForm, uniqueEmail, uniqueIp } from './helpers'
import { mailsTo, waitForMail } from './mail-server'
import { setIdentity, SUITE_TOOLS } from './suite-server'

// Erstes Passwort für Konten, die sich bisher nur über ein anderes Tool anmelden (requestFirstPassword).

/** Konto ohne Passwort, angemeldet über Tool A. */
async function federatedAccount(page: Page, email = uniqueEmail('ohne-passwort')) {
  await page.context().clearCookies()
  const account = await createAccount('ADMIN', { password: null, email })
  const sub = `konto-${account.id}`
  await prisma.externalIdentity.create({ data: { issuer: SUITE_TOOLS.a.origin, subject: sub, userId: account.id } })
  setIdentity('a', { sub, email, name: 'Person ohne Passwort', role: 'CREATOR' })
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp() })
  await page.goto('/login')
  await page.getByRole('link', { name: `Mit ${SUITE_TOOLS.a.label} anmelden`, exact: true }).click()
  await page.waitForURL(url => url.origin === new URL(BASE_URL).origin && !url.pathname.startsWith('/api/suite') && url.pathname !== '/login')
  await page.goto('/account')
  return account
}

test.afterEach(() => setIdentity('a', null))

test('Link per Mail, danach Anmeldung mit eigenem Passwort - auch für Admins', async ({ page, browser }) => {
  const account = await federatedAccount(page)
  await expect(page.getByRole('heading', { name: 'Passwort ändern' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Link zuschicken' }).click()
  await expect(page.getByText(`Link verschickt an ${account.email}`)).toBeVisible()

  const mail = await waitForMail(account.email)
  expect(mail.subject).toContain('Passwort festlegen')
  const link = mail.text!.match(/https?:\/\/\S+token=\S+/)![0]

  const other = await browser.newContext()
  const fresh = await other.newPage()
  await fresh.goto(link)
  await expect(fresh.getByRole('heading', { name: 'Passwort festlegen' })).toBeVisible()
  await fresh.locator('input[name=password]').fill(PASSWORD)
  await fresh.locator('input[name=passwordConfirm]').fill(PASSWORD)
  await fresh.getByRole('button', { name: 'Passwort speichern' }).click()
  await expect(fresh.getByText('Dein Passwort wurde gesetzt')).toBeVisible()

  // Die Sitzung über das andere Tool ist beendet, die Verknüpfung bleibt, das Passwort gilt.
  await page.goto('/account')
  expect(new URL(page.url()).pathname).toBe('/login')
  expect(await prisma.externalIdentity.count({ where: { userId: account.id } })).toBe(1)
  await login(fresh, account.email)
  await fresh.goto('/account')
  await expect(fresh.getByRole('heading', { name: 'Passwort ändern' })).toBeVisible()
  await expect(fresh.getByRole('button', { name: 'Link zuschicken' })).toHaveCount(0)
  await other.close()
})

test('höchstens drei Links je Stunde, und keiner mehr, sobald es ein Passwort gibt', async ({ page }) => {
  const account = await federatedAccount(page)
  const form = await readForm(page, 'form:has(button:text("Link zuschicken"))')
  for (let i = 0; i < 3; i++) expect((await submitForm(page, form)).headers()['location']).toContain('passwordLink=1')
  expect((await submitForm(page, form)).headers()['location']).toContain('error=linklimit')
  await waitForMail(account.email, 3)

  const second = await federatedAccount(page)
  const secondForm = await readForm(page, 'form:has(button:text("Link zuschicken"))')
  await prisma.user.update({ where: { id: second.id }, data: { passwordHash: account.passwordHash ?? 'gesetzt' } })
  await submitForm(page, secondForm)
  expect(await mailsTo(second.email)).toHaveLength(0)
  expect((await prisma.user.findUniqueOrThrow({ where: { id: second.id } })).resetTokenHash).toBeNull()
})

test('gescheiterter Versand wird gemeldet; ohne Anmeldung passiert nichts', async ({ page }) => {
  await federatedAccount(page, uniqueEmail('ohne-passwort', 'nomail.test'))
  const form = await readForm(page, 'form:has(button:text("Link zuschicken"))')
  await page.getByRole('button', { name: 'Link zuschicken' }).click()
  await expect(page.getByText('Die Mail konnte nicht verschickt werden')).toBeVisible()

  await page.context().clearCookies()
  expect((await submitForm(page, form)).headers()['location']).toContain('/login')
})
