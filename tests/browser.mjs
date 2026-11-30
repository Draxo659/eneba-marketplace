// Run against a disposable running instance. Each run creates a buyer and purchases demo keys.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {}),
})
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:8080'
  await page.goto(base)
  await page.getByRole('heading', { name: 'Staff picks' }).waitFor()
  await page.getByRole('heading', { name: 'Best deals' }).waitFor()
  assert.equal(await page.locator('.card').count(), 8)
  await page.locator('img').evaluateAll((imgs) =>
    Promise.all(
      imgs.map((img) => {
        img.loading = 'eager'
        return img.decode()
      }),
    ),
  )
  assert.equal(
    await page
      .locator('img')
      .evaluateAll((imgs) => imgs.every((i) => i.naturalWidth > 0)),
    true,
  )
  if (process.env.SCREEN_DIR)
    await page.screenshot({ path: process.env.SCREEN_DIR + '/desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  if (process.env.SCREEN_DIR)
    await page.screenshot({ path: process.env.SCREEN_DIR + '/mobile.png' })
  const search = page.getByRole('textbox', {
    name: 'Search games from any page',
  })
  await search.fill('overdirve')
  await search.press('Enter')
  await page.locator('.card').filter({ hasText: 'Neon Overdrive' }).click()
  await page.getByRole('heading', { name: 'Compare sellers' }).waitFor()
  assert.equal(await page.locator('.offer').count(), 3)
  await page.getByRole('button', { name: 'Add to cart' }).first().click()
  await page.getByRole('link', { name: 'View cart' }).click()
  await page.getByRole('link', { name: 'Sign in to checkout' }).click()
  await page.getByRole('link', { name: 'New here? Create an account' }).click()
  // Both forms have Email and Password fields. Wait for the registration form
  // to replace the login form before typing into either one.
  await page.getByRole('heading', { name: 'Create an account', exact: true }).waitFor()
  await page.getByLabel('Email address').fill(randomUUID() + '@example.test')
  await page.getByLabel('Password', { exact: true }).fill(randomUUID())
  const invalid = await page.locator('.auth input:invalid').evaluateAll(
    inputs => inputs.map(input => input.name)
  )
  assert.deepEqual(invalid, [], 'Registration fields must pass browser validation')
  const [registration] = await Promise.all([
    page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/register' &&
      response.request().method() === 'POST'
    ),
    page.getByRole('button', { name: 'Create account' }).click(),
  ])
  assert.equal(registration.status(), 200, 'Registration must return HTTP 200')
  await page.waitForURL('**/#/checkout')
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  await page.getByLabel('Simulated payment').selectOption('decline')
  await page.getByRole('button', { name: /^Pay €/ }).click()
  await page
    .getByText('Demo payment declined. Your cart is still here.')
    .waitFor()
  await page.getByLabel('Simulated payment').selectOption('approve')
  await page.getByRole('button', { name: /^Pay €/ }).click()
  await page.getByRole('heading', { name: 'Your keys are ready' }).waitFor()
  const code = await page.locator('.key code').innerText()
  assert.match(code, /^DEMO-[A-F0-9]+$/)
  await page.reload()
  assert.equal(await page.locator('.key code').innerText(), code)
  await page.getByRole('link', { name: 'My orders' }).click()
  await page.getByRole('heading', { name: 'Order history' }).waitFor()
  assert.equal(await page.locator('.offer').count(), 2)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor()
  await page.goto(base + '/#/orders')
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Passed desktop and mobile storefront, search, seller selection, registration, decline, purchase, receipt reload, history and logout.',
  )
} finally {
  await browser.close()
}
