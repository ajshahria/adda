import { expect, test } from '@playwright/test'
import { befriend, person, signUp } from './people'
import releases from '../src/releases.json' with { type: 'json' }

test('first page: friends and groups as circles, with search, pins, unread counts and drafts', async ({ browser }) => {
  const [ana, ben, cat] = [person('Ana'), person('Ben'), person('Cat')]
  const [a, b, c] = await Promise.all([ana, ben, cat].map((p) => signUp(browser, p)))
  await expect(a.getByText('No friends yet')).toBeVisible()
  await befriend(a, b, ben)
  await befriend(a, c, cat)
  const circles = a.locator('aside a[href^="/chat/"]')

  await a.locator('aside').getByRole('button', { name: 'Ben' }).click() // a friend is there before any chat
  await a.getByRole('button', { name: 'Hi Ben! 👋' }).click()
  await a.locator('aside').getByRole('button', { name: 'Cat' }).click()
  await a.getByRole('button', { name: 'Hi Cat! 👋' }).click()
  await expect(circles).toHaveText([/Cat/, /Ben/]) // newest first

  await circles.filter({ hasText: 'Ben' }).click()
  await a.getByRole('button', { name: 'Chat options' }).click()
  await a.getByRole('button', { name: 'Pin chat' }).click()
  await expect(circles).toHaveText([/Ben/, /Cat/])
  await expect(circles.first().getByLabel('Pinned')).toBeVisible()

  const fromAna = b.locator('aside').getByRole('link', { name: /Ana/ })
  await expect(fromAna.getByLabel('1 unread')).toBeVisible()
  await fromAna.click()
  await expect(fromAna.getByLabel('1 unread')).toBeHidden()
  await expect(a.getByText('Seen', { exact: true })).toBeVisible() // live

  await a.getByRole('textbox', { name: 'Message', exact: true }).fill('not sent yet')
  await circles.filter({ hasText: 'Cat' }).click()
  await expect(circles.filter({ hasText: 'Ben' })).toContainText('Draft')

  await a.getByRole('searchbox', { name: 'Search chats' }).fill('be')
  await expect(circles).toHaveText([/Ben/])
  await a.getByRole('tab', { name: 'Groups' }).click()
  await expect(a.getByText('No groups yet.')).toBeVisible()
})

test('a group can be started from the first page, and a phone switches chats without going back', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  await befriend(a, b, ben)
  await a.setViewportSize({ width: 375, height: 740 })
  await a.getByRole('button', { name: 'New group' }).click()
  await a.getByLabel('Group name').fill('Tea club')
  await a.getByRole('checkbox', { name: 'Ben' }).check()
  await a.getByRole('button', { name: 'Create group' }).click()
  await expect(a.getByRole('heading', { name: 'Tea club' })).toBeVisible()
  await b.getByRole('tab', { name: 'Groups' }).click()
  await expect(b.getByRole('link', { name: /Tea club/ })).toBeVisible() // live

  await a.getByRole('link', { name: 'Back to chats' }).click()
  await expect(a.getByRole('tab', { name: 'Groups', selected: true })).toBeVisible()
  await a.getByRole('tab', { name: 'Friends' }).click()
  await a.locator('aside').getByRole('button', { name: 'Ben' }).click()
  const strip = a.getByRole('navigation', { name: 'Switch chat' })
  await strip.getByRole('link', { name: 'Tea club' }).click()
  await expect(a.getByRole('heading', { name: 'Tea club' })).toBeVisible()
  await strip.getByRole('link', { name: 'Ben' }).click()
  await expect(a.getByRole('heading', { name: 'Ben' })).toBeVisible()

  // The back button is left of the picture on every screen, big enough to tap.
  for (const width of [375, 1200]) {
    await a.setViewportSize({ width, height: 740 })
    await a.locator('aside').getByRole('link', { name: 'Ben' }).or(strip.getByRole('link', { name: 'Ben' })).filter({ visible: true }).click()
    const back = a.getByRole('link', { name: 'Back to chats' })
    const [button, picture] = await Promise.all([back.boundingBox(), a.locator('section header').getByText('B', { exact: true }).boundingBox()])
    expect(Math.min(button!.width, button!.height)).toBeGreaterThanOrEqual(44)
    expect(button!.x + button!.width).toBeLessThanOrEqual(picture!.x)
    await back.click()
    await expect(a.getByRole('heading', { name: 'Ben' })).toBeHidden()
    await expect(a.getByRole('tab', { name: 'Friends', selected: true })).toBeVisible()
  }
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
  await expect(page.getByRole('tab', { name: 'Friends' })).toBeVisible()
  await expect(card).toBeHidden()

  await page.evaluate(() => localStorage.setItem('adda-version', '0.0.1'))
  await page.reload()
  await card.getByRole('link').click()
  await expect(page.getByText('Up to date')).toBeVisible()
  await expect(page.getByRole('listitem').first()).toHaveText(releases[0].changes[0])
  await page.getByRole('link', { name: 'Open chats' }).click()
  await expect(page.getByRole('tab', { name: 'Friends' })).toBeVisible()
  await expect(card).toBeHidden() // reading the page counts

  await page.route('**/version.json', (r) => r.fulfill({ json: { version: '99.0.0', whatsNew: 'Something new' } }))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(card).toContainText('Adda 99.0.0 is ready')
  const reloaded = page.waitForEvent('load')
  await card.getByRole('button', { name: 'Update' }).click()
  await reloaded
  await expect(page).toHaveURL(/\/whats-new$/)
})

test('tapping an update notification loads the newest version and keeps unsent text', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  await befriend(a, b, ben)
  await a.locator('aside').getByRole('button', { name: 'Ben' }).click()
  await a.getByRole('textbox', { name: 'Message', exact: true }).fill('half a thou')

  // A test browser shows no notifications, so tell the service worker that one was tapped.
  const started = a.context().waitForEvent('serviceworker')
  await a.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready })
  const loaded = a.waitForEvent('load')
  await (await started).evaluate(() => {
    self.dispatchEvent(Object.assign(new Event('notificationclick'), { notification: { data: '/whats-new', close() {} }, waitUntil() {} }))
  })
  await loaded
  await expect(a.getByText('Up to date')).toBeVisible()
  await a.getByRole('link', { name: 'Open chats' }).click()
  await a.getByRole('tab', { name: 'Friends' }).click()
  await a.getByRole('link', { name: /Ben/ }).click()
  await expect(a.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('half a thou')

  // Logging out leaves nothing behind for the next person on this device.
  await a.getByLabel('Your profile').click()
  await a.getByRole('button', { name: 'Log out' }).click()
  await expect(a.getByRole('heading', { name: 'Log in' })).toBeVisible()
  await a.reload()
  expect(await a.evaluate(() => sessionStorage.getItem('adda-drafts'))).toBe('[]')
})
