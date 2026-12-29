import { expect, test, type Locator, type Page } from '@playwright/test'
import { befriend, person, signUp } from './people'

/** Random dots, which PNG cannot make smaller, so the file is about 3 bytes per pixel. */
async function photo(page: Page, width: number, height: number) {
  const url = await page.evaluate(([w, h]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const dots = new ImageData(w, h)
    for (let i = 0; i < dots.data.length; i++) dots.data[i] = i % 4 === 3 ? 255 : Math.random() * 256
    canvas.getContext('2d')!.putImageData(dots, 0, 0)
    return canvas.toDataURL('image/png')
  }, [width, height])
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') }
}

/** The real size of the picture the browser drew. It stays 0 x 0 when the picture is missing or broken. */
const expectSize = (img: Locator, width: number, height: number) =>
  expect.poll(() => img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([width, height])

test('a big photo arrives live and stays, a wrong file is refused, and friends see a new profile photo', async ({ browser }) => {
  const [ana, ben] = [person('Ana'), person('Ben')]
  const [a, b] = await Promise.all([signUp(browser, ana), signUp(browser, ben)])
  await befriend(a, b, ben)
  await b.getByRole('button', { name: 'Chat with Ana' }).click()
  await expect(b.getByPlaceholder('Write a message')).toBeVisible()
  await a.getByRole('button', { name: 'Chat with Ben' }).click()

  const big = await photo(a, 2000, 1500)
  expect(big.buffer.length).toBeGreaterThan(5 * 1024 * 1024)
  await a.getByLabel('Add a photo').setInputFiles(big)
  await a.getByRole('button', { name: 'Send' }).click()
  const arrived = b.getByAltText('Photo in chat')
  await expectSize(arrived, 1600, 1200) // shrunk to fit 1600
  await b.reload()
  await expectSize(arrived, 1600, 1200)

  await a.getByLabel('Add a photo').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') })
  await a.getByRole('button', { name: 'Send' }).click()
  await expect(a.getByText('Use a JPG, PNG or WebP image')).toBeVisible()
  await expect(a.getByAltText('Photo in chat')).toHaveCount(1)

  await a.getByLabel('Your profile').click()
  await a.getByLabel('Change photo').setInputFiles(await photo(a, 800, 600))
  await a.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(a.getByText('Profile saved')).toBeVisible()
  await b.reload()
  await expectSize(b.getByRole('link', { name: /Ana/ }).locator('img'), 512, 384)
})
