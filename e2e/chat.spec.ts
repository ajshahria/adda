import { expect, test, type Page } from '@playwright/test'
import { befriend, logIn, person, signUp } from './people'

test('two people sign up, become friends and chat; one changes password, then leaves', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])

  await befriend(a, b, ben)
  await b.locator('aside').getByRole('button', { name: 'Ana' }).click()
  await b.getByRole('button', { name: 'Hi Ana! 👋' }).click() // the first message is one tap
  await expect(b.getByRole('button', { name: 'Hi Ana! 👋' })).toBeHidden()
  await b.getByRole('textbox', { name: 'Message', exact: true }).fill('Cha khabi?')
  await b.getByRole('textbox', { name: 'Message', exact: true }).press('Enter')
  await a.getByRole('link', { name: /Ben/ }).click()
  await expect(a.getByText('Cha khabi?').last()).toBeVisible()

  // Both chats are open now, so this one has to arrive live.
  await a.getByRole('textbox', { name: 'Message', exact: true }).fill('Always!')
  await a.getByRole('textbox', { name: 'Message', exact: true }).press('Enter')
  await expect(b.locator('section').getByText('Always!')).toBeVisible()

  // My messages sit on the right, theirs on the left.
  const middleOf = async (page: Page, text: string) => {
    const [words, chat] = await Promise.all([page.locator('section li').getByText(text).boundingBox(), page.locator('section').first().boundingBox()])
    return (words!.x + words!.width / 2 - chat!.x) / chat!.width
  }
  expect(await middleOf(a, 'Always!')).toBeGreaterThan(0.6)
  expect(await middleOf(b, 'Always!')).toBeLessThan(0.4)

  await b.getByLabel('Your profile').click()
  await b.getByText('Change password').first().click()
  await b.getByLabel('Current password').fill('not-my-password')
  await b.getByLabel('New password').fill('second-password')
  await b.getByRole('button', { name: 'Change password' }).click()
  await expect(b.getByText('Your current password is not right')).toBeVisible()
  await b.getByLabel('Current password').fill(ben.password)
  await b.getByRole('button', { name: 'Change password' }).click()
  await expect(b.getByText('Password changed')).toBeVisible()
  await b.getByRole('button', { name: 'Log out' }).click()
  await logIn(b, { ...ben, password: 'second-password' })

  await b.getByLabel('Your profile').click()
  await b.getByText('Delete my account').first().click()
  const forGood = b.getByRole('button', { name: 'Delete my account for good' })
  await expect(forGood).toBeDisabled()
  await b.getByLabel(/Type your username/).fill(ben.username)
  await forGood.click()
  await expect(b.getByRole('heading', { name: 'Log in' })).toBeVisible()
  await logIn(b, { ...ben, password: 'second-password' })
  await expect(b.getByRole('alert')).toBeVisible()

  await a.reload()
  await expect(a.getByRole('heading', { name: 'Deleted user' })).toBeVisible()
  await expect(a.getByText('Cha khabi?').last()).toBeVisible()
})

test('an email link works in a different browser from the one that asked for it', async ({ browser, request }) => {
  const cara = person('Cara')
  const computer = await signUp(browser, cara)
  await computer.getByLabel('Your profile').click()
  await computer.getByRole('button', { name: 'Log out' }).click()
  await computer.getByRole('button', { name: 'Forgot password?' }).click()
  await computer.getByLabel('Email').fill(cara.email)
  await computer.getByRole('button', { name: 'Send reset link' }).click()
  await expect(computer.getByText('a reset link is on its way')).toBeVisible()

  // The local Supabase catches every email here instead of sending it.
  const mail = 'http://127.0.0.1:54324/api/v1'
  const { messages } = await (await request.get(`${mail}/search?query=${encodeURIComponent(`to:${cara.email}`)}`)).json()
  const { HTML } = await (await request.get(`${mail}/message/${messages[0].ID}`)).json()
  const link = HTML.match(/href="([^"]*\/verify[^"]*)"/)[1].replaceAll('&amp;', '&')

  const phone = await (await browser.newContext()).newPage()
  await phone.goto(link)
  await phone.getByLabel('New password').fill('second-password')
  await phone.getByRole('button', { name: 'Save password' }).click()
  await expect(phone.getByRole('tab', { name: /Friends/ })).toBeVisible()
})

test('the install card waits for the browser, and stays away after "Not now"', async ({ page }) => {
  const card = page.getByRole('complementary', { name: 'Install Adda' })
  const offer = () => page.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.title = 'asked' } })))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()
  await expect(card).toBeHidden()
  await offer()
  await card.getByRole('button', { name: 'Install' }).click()
  await expect(page).toHaveTitle('asked')
  await expect(card).toBeHidden()
  await offer()
  await card.getByRole('button', { name: 'Not now' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()
  await offer()
  await expect(card).toBeHidden()
})
