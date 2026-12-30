import { expect, test, type Browser, type Page } from '@playwright/test'
import { loadEnv } from 'vite'
import { befriend, person, signUp } from './people'

const env = loadEnv('production', process.cwd(), 'VITE_')

/** Ana and Ben, already friends, each with their chat open. Ben has said "Hi Ana! 👋". */
async function chatting(browser: Browser) {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  await befriend(a, b, ben)
  await b.getByRole('button', { name: 'Chat with Ana' }).click()
  await b.getByRole('button', { name: 'Hi Ana! 👋' }).click()
  await a.getByRole('tab', { name: /Chats/ }).click()
  await a.getByRole('link', { name: /Ben/ }).click()
  await expect(message(a, 'Hi Ana! 👋')).toBeVisible()
  return [a, b]
}

const box = (page: Page) => page.getByPlaceholder('Write a message')
const message = (page: Page, text: string) => page.locator('section li').filter({ hasText: text })

async function say(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
  await expect(message(page, text)).toBeVisible()
}

/** Sends as the person logged in on `page`, without the slow typing. Closes their app, which would reload after every message. */
async function fastSender(page: Page) {
  const conv = page.url().split('/').pop()
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!)!).access_token)
  await page.goto('about:blank')
  return async (texts: string[]) => {
    for (const [i, body] of texts.entries()) {
      if (i && i % 20 === 0) await page.waitForTimeout(10_500) // the database allows 20 messages in 10 seconds
      const sent = await page.request.post(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/send_message`, {
        headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
        data: { conv, body, image: null, reply: null },
      })
      expect(sent.ok(), await sent.text()).toBe(true)
    }
  }
}

test('someone who lost their connection gets every message they missed', async ({ browser }) => {
  test.setTimeout(90_000) // over 20 seconds of this is waiting for the limit on sending
  const [a, b] = await chatting(browser)

  // setOffline only holds back live signals and delivers them all afterwards. A lost connection loses them,
  // so nothing live reaches Ben from then on and the app has to catch up by itself.
  let lost = false
  await b.routeWebSocket(/\/realtime\//, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((signal) => { if (!lost) ws.send(signal) })
  })
  await b.reload()
  await expect(message(b, 'Hi Ana! 👋')).toBeVisible()
  let reloaded = false
  b.on('load', () => { reloaded = true })
  const missed = Array.from({ length: 55 }, (_, i) => `Missed ${String(i + 1).padStart(2, '0')}`) // over one page of 50

  lost = true
  await b.context().setOffline(true)
  const send = await fastSender(a)
  await send(missed)
  await expect(message(b, 'Missed')).toHaveCount(0)

  await b.context().setOffline(false)
  await expect(message(b, 'Missed 55')).toBeInViewport()
  const older = b.getByRole('button', { name: 'Load older messages' })
  await older.dblclick() // an impatient second tap must not add them twice
  await expect(older).toBeHidden()
  await expect(b.locator('section li p.whitespace-pre-wrap')).toHaveText(['Hi Ana! 👋', ...missed])

  lost = false
  await send(['One more'])
  await expect(message(b, 'One more')).toBeVisible()
  await expect(older).toBeHidden() // everything is loaded already
  expect(reloaded).toBe(false)
})

test('a message sent while the app is still connecting shows up', async ({ browser }) => {
  const [a, b] = await chatting(browser)
  await b.routeWebSocket(/\/realtime\//, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((m) => { setTimeout(() => server.send(m), 3000) })
  })
  await b.reload()
  await expect(message(b, 'Hi Ana! 👋')).toBeVisible()
  await say(a, 'Are you there?')
  await expect(message(b, 'Are you there?')).toBeVisible()
})

/** Holds back every answer to `fn` that is asked for before `letGo()`, so it arrives after newer ones. */
async function slowAnswers(page: Page, fn: string) {
  let slow = true, asked = 0, waiting = 0
  await page.route(`**/rpc/${fn}`, async (route) => {
    const late = slow
    const response = await route.fetch()
    if (late) { asked++; waiting++; await new Promise((done) => setTimeout(done, 3000)); waiting-- }
    await route.fulfill({ response })
  })
  return {
    letGo: async () => { await expect.poll(() => asked).toBeGreaterThan(0); slow = false },
    allArrived: async () => { expect(waiting).toBeGreaterThan(0); await expect.poll(() => waiting).toBe(0); await page.waitForTimeout(300) },
  }
}

test('a slow answer does not close the chat you just opened', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  const chats = await slowAnswers(b, 'my_conversations')
  await befriend(a, b, ben)
  await chats.letGo()
  await b.getByRole('button', { name: 'Chat with Ana' }).click()
  await expect(b.getByRole('heading', { name: 'Ana' })).toBeVisible()
  await chats.allArrived()
  await expect(b.getByRole('heading', { name: 'Ana' })).toBeVisible()
})

test('a slow answer does not hide a new friend request', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  const people = await slowAnswers(b, 'my_people')
  await b.reload()
  await b.getByRole('tab', { name: /Friends/ }).click()
  await people.letGo()
  await a.getByRole('tab', { name: /Friends/ }).click()
  await a.getByRole('searchbox').fill(ben.username)
  await a.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(b.getByRole('button', { name: 'Accept' })).toBeVisible()
  await people.allArrived()
  await expect(b.getByRole('button', { name: 'Accept' })).toBeVisible()
})

test('a reply and a reaction arrive live, and a second tap removes the reaction', async ({ browser }) => {
  const [a, b] = await chatting(browser)
  await say(a, 'Tea at five?')
  const asked = message(b, 'Tea at five?')
  await asked.hover()
  await asked.getByRole('button', { name: 'Reply' }).click()
  await expect(b.getByText('Replying to Ana: Tea at five?')).toBeVisible()
  await say(b, 'See you there')
  await expect(b.getByText('Replying to')).toBeHidden()
  await expect(message(a, 'See you there')).toContainText('AnaTea at five?') // the quote: who, then what

  const first = (page: Page) => message(page, 'Tea at five?').first() // the reply quotes the same words
  await first(b).hover()
  await first(b).getByRole('button', { name: 'React and more' }).click()
  await first(b).getByRole('button', { name: 'React with ❤️' }).click()
  await expect(first(a).getByRole('button', { name: '❤️ 1' })).toBeVisible()
  await first(b).getByRole('button', { name: '❤️ 1', pressed: true }).click()
  await expect(first(b).getByRole('button', { name: '❤️ 1' })).toBeHidden()
  await expect(first(a).getByRole('button', { name: '❤️ 1' })).toBeHidden()
})

test('unsent text waits in its own chat, and an unfinished edit does not replace it', async ({ browser }) => {
  const [, b] = await chatting(browser)
  await b.getByRole('tab', { name: /Chats/ }).click()
  await b.getByRole('button', { name: 'New chat' }).click()
  await b.getByRole('dialog').getByRole('button', { name: 'New group' }).click()
  await b.getByLabel('Group name').fill('Tea club')
  await b.getByRole('dialog').getByText('Ana').click()
  await b.getByRole('button', { name: 'Create group' }).click()
  await expect(b.getByRole('heading', { name: 'Tea club' })).toBeVisible() // it opens by itself
  const open = async (chat: string) => {
    await b.getByRole('link', { name: chat }).click()
    await expect(b.getByRole('heading', { name: chat })).toBeVisible()
  }

  await open('Ana')
  await box(b).fill('Half a thought')
  await open('Tea club')
  await expect(box(b)).toHaveValue('')
  await open('Ana')
  await expect(box(b)).toHaveValue('Half a thought')

  const mine = message(b, 'Hi Ana! 👋')
  await mine.hover()
  await mine.getByRole('button', { name: 'React and more' }).click()
  await mine.getByRole('button', { name: 'Edit message' }).click()
  await expect(box(b)).toHaveValue('Hi Ana! 👋')
  await box(b).fill('Hello Ana, edited')
  await open('Tea club')
  await open('Ana')
  await expect(box(b)).toHaveValue('Half a thought')
  await expect(mine).toBeVisible() // the edit was never saved
})
