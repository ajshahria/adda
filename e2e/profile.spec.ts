import { expect, test } from '@playwright/test'
import { befriend, person, signUp } from './people'

test('profile: edits are saved one by one, and friends see them live', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  await befriend(a, b, ben)
  await b.locator('aside').getByRole('button', { name: 'Ana' }).click()
  await expect(b.getByRole('heading', { name: 'Ana' })).toBeVisible()

  await a.getByLabel('Your profile').click()
  await expect(a.getByText(ana.email)).toBeVisible()
  await a.getByRole('button', { name: 'Edit about' }).click()
  await a.getByLabel('About').fill('Tea first')
  await a.getByRole('button', { name: 'Save' }).click()
  await expect(a.getByText('About saved')).toBeVisible()
  await a.getByRole('button', { name: 'Edit name' }).click()
  await a.getByRole('textbox', { name: /^Name/ }).fill('Ana Rahman')
  await a.getByRole('button', { name: 'Save' }).click()
  await expect(a.getByRole('heading', { name: 'Ana Rahman' })).toBeVisible()
  await expect(a.getByText('Tea first')).toBeVisible() // saving one keeps the other

  await a.getByRole('button', { name: 'Edit name' }).click()
  await a.getByRole('button', { name: 'Cancel' }).click()
  await expect(a.getByRole('button', { name: 'Edit name' })).toBeVisible()

  // Ben's chat is open the whole time.
  await b.getByRole('button', { name: 'Ana Rahman', exact: true }).click()
  await expect(b.getByRole('dialog')).toContainText('Tea first')
  await expect(b.getByRole('dialog')).toContainText(`@${ana.username}`)
  await expect(b.getByRole('dialog')).not.toContainText(ana.email)

  await a.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await a.getByRole('button', { name: 'Copy username' }).click()
  await expect(a.getByText('Username copied')).toBeVisible()
  expect(await a.evaluate(() => navigator.clipboard.readText())).toBe(ana.username)
  await a.getByRole('link', { name: 'Back to chats' }).click()
  await expect(a.getByRole('tab', { name: /Friends/ })).toBeVisible()
})
