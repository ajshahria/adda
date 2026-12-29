import { expect, test } from '@playwright/test'
import { befriend, person, signUp } from './people'

test('inbox: search, filters, pinning, ticks and drafts', async ({ browser }) => {
  const [ana, ben, cat] = [person('Ana'), person('Ben'), person('Cat')]
  const [a, b, c] = await Promise.all([ana, ben, cat].map((p) => signUp(browser, p)))
  await befriend(a, b, ben)
  await befriend(a, c, cat)
  const rows = a.getByRole('main').or(a.locator('aside')).getByRole('link')

  await a.getByRole('tab', { name: /Chats/ }).click()
  await expect(a.getByText('No chats yet')).toBeVisible()
  await a.getByRole('button', { name: 'Start a chat' }).click()
  await a.getByRole('dialog').getByRole('button', { name: /Ben/ }).click()
  await a.getByRole('button', { name: 'Hi Ben! 👋' }).click()
  await expect(rows.filter({ hasText: 'Ben' }).getByLabel('Sent')).toBeVisible()
  await a.getByRole('button', { name: 'New chat' }).click()
  await a.getByRole('dialog').getByRole('button', { name: /Cat/ }).click()
  await a.getByRole('button', { name: 'Hi Cat! 👋' }).click()
  await expect(rows).toHaveText([/Cat/, /Ben/]) // newest first

  await rows.filter({ hasText: 'Ben' }).click()
  await a.getByRole('button', { name: 'Chat options' }).click()
  await a.getByRole('button', { name: 'Pin chat' }).click()
  await expect(rows).toHaveText([/Ben/, /Cat/])
  await expect(rows.first().getByLabel('Pinned')).toBeVisible()

  await b.getByRole('tab', { name: /Chats/ }).click()
  await b.getByRole('button', { name: 'Unread' }).click()
  await b.getByRole('link', { name: /Ana/ }).click()
  await expect(b.getByRole('link', { name: /Ana/ })).toBeVisible() // stays while it is open
  await expect(rows.filter({ hasText: 'Ben' }).getByLabel('Seen')).toBeVisible() // live

  await a.getByPlaceholder('Write a message').fill('not sent yet')
  await rows.filter({ hasText: 'Cat' }).click()
  await expect(rows.filter({ hasText: 'Ben' })).toContainText('Draft: not sent yet')

  await a.getByRole('searchbox', { name: 'Search chats' }).fill('be')
  await expect(rows).toHaveText([/Ben/])
  await a.getByRole('searchbox', { name: 'Search chats' }).fill('')
  await a.getByRole('button', { name: 'Groups' }).click()
  await expect(a.getByText('No groups yet.')).toBeVisible()
})

test('an update is offered while an old version is open, and introduced once', async ({ browser }) => {
  const page = await signUp(browser, person('Dia'))
  const card = page.getByRole('complementary', { name: 'App update' })
  const { version, whatsNew } = await (await page.request.get('/version.json')).json()
  await expect(card).toBeHidden() // nothing to tell someone new

  await page.evaluate(() => localStorage.setItem('adda-version', '0.0.1'))
  await page.reload()
  await expect(card).toContainText(`New in Adda ${version}`)
  await expect(card).toContainText(whatsNew)
  await card.getByRole('button', { name: 'Got it' }).click()
  await page.reload()
  await expect(page.getByRole('tab', { name: /Chats/ })).toBeVisible()
  await expect(card).toBeHidden()

  await page.route('**/version.json', (r) => r.fulfill({ json: { version: '99.0.0', whatsNew: 'Something new' } }))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(card).toContainText('Adda 99.0.0 is ready')
  const reloaded = page.waitForEvent('load')
  await card.getByRole('button', { name: 'Update' }).click()
  await reloaded
})
