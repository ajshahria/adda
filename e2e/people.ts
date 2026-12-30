import { expect, type Browser, type Page } from '@playwright/test'

export interface TestPerson { name: string; username: string; email: string; password: string }

/** Someone new, with a username nobody else in this run has. */
export function person(name: string): TestPerson {
  const username = `${name.toLowerCase()}_${Math.random().toString(36).slice(2, 10)}`
  return { name, username, email: `${username}@example.com`, password: 'first-password' }
}

export async function signUp(browser: Browser, who: TestPerson) {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Your name').fill(who.name)
  await page.getByLabel('Username').fill(who.username)
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(who.password)
  await page.locator('form').getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('tab', { name: /Friends/ })).toBeVisible()
  return page
}

export async function logIn(page: Page, who: TestPerson) {
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(who.password)
  await page.locator('form').getByRole('button', { name: 'Log in' }).click()
}

export async function askToBeFriends(a: Page, ben: TestPerson) {
  await a.getByRole('button', { name: 'Add friend' }).click()
  await a.getByRole('dialog').getByRole('searchbox').fill(ben.username)
  await a.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(a.getByRole('dialog').getByRole('button', { name: 'Cancel' })).toBeVisible()
  await a.getByRole('button', { name: 'Close' }).click()
}

/** `a` asks, `b` accepts. */
export async function befriend(a: Page, b: Page, ben: TestPerson) {
  await askToBeFriends(a, ben)
  await b.getByRole('button', { name: /friend request/ }).click()
  await b.getByRole('button', { name: 'Accept' }).click()
  await b.getByRole('button', { name: 'Close' }).click()
}
