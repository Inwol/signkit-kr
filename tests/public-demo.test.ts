import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { hash } from '../server/store'
import { PDFDocument } from 'pdf-lib'
test('Public sample works offline in Korean and English and produces a matching PDF digest', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const en of [false, true]) {
    const page = await browser.newPage({ viewport: { width: en ? 390 : 1250, height: 900 } })
    page.setDefaultTimeout(4500)
    const blocked: string[] = []
    await page.route('**/*', async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1)
      const mime = (
        { 'index.html': 'text/html', 'demo.js': 'text/javascript', 'demo.css': 'text/css' } as Record<
          string,
          string
        >
      )[name]
      if (!mime) {
        blocked.push(name)
        return route.abort()
      }
      await route.fulfill({ contentType: mime + '; charset=utf-8', body: readFileSync('docs/' + name) })
    })
    await page.goto('https://signkit.invalid/index.html' + (en ? '?en' : ''))
    assert.equal(await page.locator('#next').textContent(), en ? 'Start demo →' : '체험 시작 →')
    await page.click('#next')
    for (const sel of ['#sign', '#stamp']) {
      await page.click(sel)
      assert.ok(await page.isDisabled('#next'))
      await page.check('input')
      await page.click('#next')
    }
    await page.waitForFunction(() => document.querySelector('code')?.textContent?.length === 64)
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
    const bytes = readFileSync(await download.path())
    assert.equal(hash(bytes), await page.textContent('code'))
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(blocked, [])
    await page.close()
  }
})
