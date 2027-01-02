import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, expect, test } from '@playwright/test'

const user = { id: 7, name: 'Test Coug', email: 'student@wsu.edu' }
const listing = {
  id: 42, owner_id: 2, owner: { id: 2, name: 'Jordan Reyes' },
  title: 'A long campus listing title for a multivariable calculus textbook',
  description: 'A clean copy with a few notes. Pickup at the student center.',
  category: 'textbooks', listing_type: 'sell', status: 'available',
  price: 25, images: [], created_at: '2026-10-01T00:00:00Z',
}

async function expectTextToFit(page, selector) {
  const problems = await page.locator(selector).evaluateAll(elements => {
    const issues = []
    const textRuns = []
    for (const element of elements) {
      if (element.closest('.sr-only')) continue
      const box = element.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(element)
      const text = element.textContent.trim()
      if (box.width === 0 || box.height === 0 || !text) continue
      const clipsVertically = ['hidden', 'clip'].includes(getComputedStyle(element).overflowY)
      for (const rect of range.getClientRects()) {
        if (rect.width === 0 || rect.height === 0) continue
        // Font ascenders and descenders can extend past a tight line box.
        if (rect.left < Math.max(0, box.left) - 2 ||
            rect.right > Math.min(innerWidth, box.right) + 2 ||
            (clipsVertically && (rect.top < box.top - 2 || rect.bottom > box.bottom + 2))) {
          issues.push(`Clipped text: ${text}`)
        }
        for (const previous of textRuns) {
          if (previous.element !== element &&
              Math.min(rect.right, previous.rect.right) - Math.max(rect.left, previous.rect.left) > 2 &&
              Math.min(rect.bottom, previous.rect.bottom) - Math.max(rect.top, previous.rect.top) > 2) {
            issues.push(`Overlapping text: ${text} and ${previous.text}`)
          }
        }
        textRuns.push({ element, rect, text })
      }
    }
    return [...new Set(issues)]
  })
  expect(problems).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )
}

for (const { width, zoom } of [{ width: 1280, zoom: 2 }, { width: 320, zoom: 1 }]) {
  test(`marketplace pages reflow at ${width}px and ${zoom * 100}% browser zoom`, async ({ baseURL, browser }, testInfo) => {
    const viewport = { width, height: 900 }
    let context
    try {
      if (zoom === 2) {
        // A test-only extension calls Chromium's native page-zoom API.
        const extension = testInfo.outputPath('zoom-extension')
        await mkdir(extension, { recursive: true })
        await writeFile(join(extension, 'manifest.json'), JSON.stringify({
          manifest_version: 3, name: 'Browser zoom test', version: '1.0',
          background: { service_worker: 'zoom.js' },
        }))
        await writeFile(join(extension, 'zoom.js'), 'chrome.runtime.onInstalled.addListener(() => {});')
        context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
          channel: 'chromium',
          args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
          viewport, reducedMotion: 'reduce',
        })
      } else {
        context = await browser.newContext({ viewport, reducedMotion: 'reduce', hasTouch: true })
      }
      await context.routeWebSocket('ws://localhost:8000/ws**', () => {})
      await context.route('http://localhost:8000/**', route => {
        const { pathname } = new URL(route.request().url())
        const responses = {
          '/auth/refresh': { token: 'access', user },
          '/auth/ws-ticket': { ticket: 'sample' },
          '/listings': [listing],
          '/listings/42': listing,
        }
        return route.fulfill({ json: responses[pathname] ?? {} })
      })
      const page = context.pages()[0] ?? await context.newPage()
      await page.goto(baseURL)
      if (zoom === 2) {
        const extensionWorker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
        expect(await extensionWorker.evaluate(async factor => {
          const [tab] = await chrome.tabs.query({ active: true })
          await chrome.tabs.setZoom(tab.id, factor)
          return chrome.tabs.getZoom(tab.id)
        }, zoom)).toBe(zoom)
        await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width / zoom)
      }
      await expect(page.getByRole('heading', { name: 'Buy, sell and trade with fellow WSU Cougs' })).toBeVisible()
      await expect(page.locator('.card-title').first()).toHaveText(listing.title)
      await page.evaluate(() => document.fonts.ready)
      await expectTextToFit(page, '#front-title, .front-more, .card-title')

      await page.goto(new URL('/listing/42', baseURL).href)
      await expect(page.getByRole('heading', { name: listing.title })).toBeVisible()
      await expectTextToFit(page, '.detail-panel h1, .detail-meta, .detail-actions button, .detail-price')

      await page.goto(new URL('/sell', baseURL).href)
      await expect(page.getByRole('heading', { name: 'List an item' })).toBeVisible()
      await expectTextToFit(page, '.wizard-step h2, .wizard-step .hint, .wizard-actions button')
      await page.getByRole('button', { name: 'Skip photos for now' }).click()
      await expect(page.getByLabel('Title')).toBeVisible()
      await expectTextToFit(page, '.page-title, .wizard-progress button, .wizard-step h2, .field label, .wizard-actions button')
    } finally {
      await context?.close()
    }
  })
}

test('navigation honors reduced transparency and stronger contrast', async ({ page }) => {
  await page.route('http://localhost:8000/**', route => route.fulfill({ json: [] }))
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-reduced-transparency', value: 'reduce' },
      { name: 'prefers-contrast', value: 'more' },
    ],
  })
  await page.goto('/')
  const masthead = page.locator('.masthead')
  await expect(masthead).toHaveCSS('backdrop-filter', 'none')
  const colors = await masthead.evaluate(element => {
    const { borderBottomColor, color } = getComputedStyle(element)
    const { backgroundColor, backdropFilter } = getComputedStyle(element, '::before')
    if (backdropFilter !== 'none') throw Error(backdropFilter)
    return { backgroundColor, borderBottomColor, color }
  })
  expect(colors.backgroundColor).toBe('rgb(251, 250, 248)')
  expect(colors.borderBottomColor).toBe(colors.color)
})
