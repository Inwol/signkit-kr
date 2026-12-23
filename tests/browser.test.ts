import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { type AddressInfo } from 'node:net'
import { chromium, type Page } from 'playwright'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { server } from '../server/http'
import { Store, hash, randomToken } from '../server/store'
import { Signing } from '../server/service'
import { localArchive } from '../server/providers'

const capture = process.env.CAPTURE_DEMO === '1'
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
async function screenshot(page: Page, name: string) {
  if (capture) await page.screenshot({ path: 'tmp/' + name + '.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
}

test('관리자 서식 편집부터 모바일 서명과 PDF 다운로드까지', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'signkit-web-'))
  const db = new Store(dir, randomToken())
  const app = new Signing(db, {
    demo: true,
    origin: '',
    archive: localArchive(dir),
    sms: async () => assert.fail(),
  })
  const adminKey = randomToken()
  const http = server(app, adminKey).listen(0, '127.0.0.1')
  t.after(() => {
    http.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await once(http, 'listening')
  const origin = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
  app.config.origin = origin
  const testProfile = { name: '한예시', phone: '01000000000', courseName: '기초 디자인', courseRound: '2' }
  const [first] = app.create([{ profile: testProfile }], 'demo')
  assert.equal((await fetch(origin + '/api/admin/template')).status, 401)
  assert.equal(
    (
      await fetch(origin + '/api/admin/template', {
        headers: { authorization: 'Bearer ' + adminKey, origin: 'https://other.invalid' },
      })
    ).status,
    403,
  )
  assert.equal((await fetch(origin + '/.env')).status, 404)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const admin = await browser.newPage({ viewport: { width: 1180, height: 760 } })
  const errors: string[] = []
  admin.on('pageerror', (e) => errors.push(e.message))
  admin.setDefaultTimeout(6000)
  await admin.goto(origin + '/#' + adminKey)
  await admin.getByText('한예시').waitFor()
  assert.equal(admin.url(), origin + '/')
  await click(admin, '서식 편집')
  await admin.getByLabel('서류 본문 편집').waitFor()
  await admin.getByLabel('묶음 이름').fill('두 번째 버전')
  await click(admin, '버전 저장')
  await admin.getByText(/새 서식이 저장/).waitFor()
  await screenshot(admin, 'editor')
  await click(admin, '서명함')
  await click(admin, '새 서명 요청')
  await admin.getByLabel('이름 1').fill('윤가상')
  await admin.getByLabel('연락처 1').fill('01000000001')
  await click(admin, '1명 서명 링크 만들기')
  await admin.getByText('서명 링크 준비 완료').waitFor()
  await click(admin, '닫기')
  await admin.getByText('윤가상').waitFor()
  await screenshot(admin, 'admin')
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(first.url)
  await page.getByText('교육 참여 서류', { exact: true }).waitFor()
  await click(page, '다음 서류 열기')
  await page.getByText('내용을 확인했습니다', { exact: true }).waitFor()
  await screenshot(page, 'mobile')
  await click(page, '내용을 확인했습니다')
  assert.equal(await page.locator('dialog').count(), 0)
  await page.reload()
  await page.getByText('1 / 2개 확인').waitFor()
  await click(page, '다음 서류 열기')
  await click(page, '내용에 동의합니다')
  await click(page, '인증번호 받기')
  const code = await page.getByTestId('code').innerText()
  await page.getByPlaceholder('숫자 6자리').fill(code)
  await click(page, '인증하기')
  await page.getByRole('button', { name: '전통 사각 도장' }).waitFor()
  assert.equal(await page.locator('.stamps img').count(), 8)
  await screenshot(page, 'styles')
  await click(page, '전통 사각 도장')
  await page.getByRole('checkbox').check()
  const download = page.waitForEvent('download', { timeout: 30000 })
  await click(page, '서명 완료')
  await page.getByRole('button', { name: '서명본 PDF 받기' }).click({ timeout: 25000 })
  const file = await download
  const bytes = readFileSync(await file.path())
  assert.equal(hash(bytes), app.admin(first.id).pdfHash)
  assert.deepEqual(await app.download(first.id), bytes)
  if (capture) {
    mkdirSync('tmp/pdfs', { recursive: true })
    writeFileSync('tmp/pdfs/sample.pdf', bytes)
  }
  const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true })
  const doc = await loading.promise
  assert.ok(doc.numPages >= 3)
  let text = ''
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    text += content.items.map((item) => ('str' in item ? item.str : '')).join('')
  }
  for (const value of [
    '교육참여안내',
    '교육자료이용동의',
    '한예시',
    '전자서명감사기록',
    '전통사각도장',
    '연습용코드',
  ]) {
    assert.ok(text.replace(/\s/g, '').includes(value), value)
  }
  await loading.destroy()
  const next = app.list(0).items[0]
  await page.goto('about:blank')
  await page.goto(next.url)
  await click(page, '다음 서류 열기')
  await click(page, '내용을 확인했습니다')
  await click(page, '다음 서류 열기')
  await click(page, '내용에 동의합니다')
  await click(page, '인증번호 받기')
  await page.getByPlaceholder('숫자 6자리').fill(await page.getByTestId('code').innerText())
  await click(page, '인증하기')
  await click(page, '직접 쓰기')
  const canvas = await page.locator('canvas').boundingBox()
  assert.ok(canvas)
  await page.mouse.move(canvas.x + 40, canvas.y + 30)
  await page.mouse.down()
  await page.mouse.move(canvas.x + 130, canvas.y + 70, { steps: 10 })
  await page.mouse.move(canvas.x + 180, canvas.y + 35, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('checkbox').check()
  await click(page, '서명 완료')
  await page.getByRole('button', { name: '서명본 PDF 받기' }).waitFor({ timeout: 25000 })
  assert.equal(db.get(next.id).style, '직접 그린 서명')
  assert.deepEqual(errors, [])
})
