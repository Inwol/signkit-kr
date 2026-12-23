import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { hash } from '../server/store'
const capture = process.env.CAPTURE_DEMO === '1'
async function snapshot(page: Page, name: string) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  if (capture) {
    mkdirSync('tmp', { recursive: true })
    await page.screenshot({ path: 'tmp/' + name + '.png', fullPage: true })
  }
}
const click = async (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()

test(
  '데모 실행 → PDF 배치 → 비회원 순차 서명 → 기록과 완료본 검증 → 링크 접수',
  { timeout: 90000 },
  async (t) => {
    const socket = createServer().listen(0, '127.0.0.1')
    await once(socket, 'listening')
    const port = String((socket.address() as AddressInfo).port)
    await new Promise<void>((r) => socket.close(() => r()))
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/demo.ts'], {
      env: { ...process.env, DEMO_PORT: port },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    t.after(() => {
      if (child.exitCode === null) child.kill('SIGTERM')
    })
    let url = ''
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.includes('관리자 화면 열기')) {
        url = line.split('  ').at(-1)!
        break
      }
    }
    assert.ok(url)
    const origin = new URL(url).origin
    const adminKey = url.split('#')[1]
    const headers = { Authorization: 'Bearer ' + adminKey }
    const request = (path: string, init?: RequestInit) => fetch(origin + '/api/v2/' + path, init)
    assert.equal((await request('dashboard')).status, 401)
    assert.equal(
      (await request('dashboard', { headers: { ...headers, Origin: 'https://invalid.example' } })).status,
      403,
    )
    assert.equal(
      (
        await request('assets', {
          method: 'POST',
          headers: { ...headers, 'content-type': 'image/png' },
          body: 'x',
        })
      ).status,
      415,
    )
    assert.equal(
      (
        await request('assets', {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/pdf' },
          body: 'not-pdf',
        })
      ).status,
      400,
    )
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const errors: string[] = []
    async function tab(mobile = false) {
      const p = await browser.newPage(
        mobile
          ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
          : { viewport: { width: 1340, height: 940 } },
      )
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => errors.push(e.message))
      return p
    }
    const a = await tab()
    await a.goto(url)
    await a.getByText('작업물 인수 확인서').waitFor()
    assert.equal(a.url(), origin + '/')
    await snapshot(a, 'workspace')
    // Make a two-page original with no outside material.
    const pdf = await PDFDocument.create()
    for (const [n, dims] of [
      [1, [595, 842]],
      [2, [640, 480]],
    ] as const) {
      const page = pdf.addPage([...dims])
      page.drawText('SignKit KR   /   Sample   0' + n, { x: 45, y: dims[1] - 80, size: 20 })
    }
    const file = Buffer.from(await pdf.save())
    await click(a, 'PDF로 시작')
    await a
      .locator('input[type=file]')
      .setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: file })
    await a.locator('[data-page="1"]').waitFor()
    await a.getByLabel('템플릿 이름').fill('시안 전달 확인')
    await a.getByLabel('참여자 수').selectOption('2')
    async function place(page: number, kind: string, x: number, y: number) {
      await click(a, kind)
      const sheet = a.locator('[data-page="' + page + '"]')
      const box = (await sheet.boundingBox())!
      await sheet.click({ position: { x: x * box.width, y: y * box.height } })
    }
    await place(0, '서명', 0.32, 0.68)
    await place(0, '텍스트', 0.32, 0.43)
    await place(0, '날짜', 0.32, 0.54)
    await place(0, '체크박스', 0.32, 0.82)
    await a.getByLabel('배정 대상').selectOption('1')
    await place(1, '도장', 0.56, 0.55)
    await snapshot(a, 'designer')
    await click(a, '저장하고 요청 준비')
    await a.getByLabel('1번 이름').fill('한예시')
    await a.getByLabel('2번 이름').fill('윤가상')
    await click(a, '요청 만들기')
    const link = a.getByRole('link', { name: '열기' })
    await link.waitFor()
    assert.equal(await link.count(), 1)
    const first = await tab(true)
    await first.goto((await link.getAttribute('href'))!)
    await first.locator('input[type=text]').fill('한예시')
    await first.locator('input[type=date]').fill('2030-01-01')
    await first.locator('.entry input[type=checkbox]').check()
    await click(first, '서명 입력')
    await click(first, '서명 2')
    await click(first, '입력란에 적용')
    await snapshot(first, 'guest')
    await first.getByRole('checkbox').last().check()
    await click(first, '서명 완료')
    await first.getByText('내 서명을 마쳤습니다').waitFor()
    await a.getByRole('dialog').getByLabel('새로고침').click()
    await a.getByText('서명 완료', { exact: true }).waitFor()
    const last = await tab(true)
    await last.goto((await link.getAttribute('href'))!)
    await click(last, '도장 입력')
    await click(last, '도장 1')
    await click(last, '입력란에 적용')
    await last.getByRole('checkbox').last().check()
    await click(last, '서명 완료')
    await last.getByText('내 서명을 마쳤습니다').waitFor({ timeout: 20000 })
    await a.getByRole('dialog').getByLabel('새로고침').click()
    await click(a, '원본·기록·완료본 검증')
    await a.getByText('해시 검증 통과').waitFor()
    const download = last.waitForEvent('download')
    await click(last, '완료 PDF 받기')
    const bytes = readFileSync(await (await download).path())
    assert.ok((await a.locator('dialog').innerText()).includes('감사 기록'))
    assert.equal(await last.locator('code').textContent(), hash(bytes))
    if (capture) writeFileSync('tmp/contract.pdf', bytes)
    const task = getDocument({ data: new Uint8Array(bytes) })
    const signed = await task.promise
    assert.ok(signed.numPages >= 3)
    const page = await signed.getPage(1)
    const content = (await page.getTextContent()).items.map((v) => ('str' in v ? v.str : '')).join('')
    assert.match(content, /한예시/)
    assert.match(content, /2030-01-01/)
    const two = (await signed.getPage(2)).getViewport({ scale: 1 })
    assert.ok(Math.abs(two.width - 640) < 2 && Math.abs(two.height - 480) < 2)
    await task.destroy()
    await click(a, '닫기')
    await click(a, '템플릿')
    await a
      .locator('.gallery .card')
      .filter({ hasText: '개별 작업 확인서' })
      .getByRole('button', { name: '서명 요청' })
      .click()
    await a.getByRole('dialog').getByRole('button', { name: '공유 링크', exact: true }).click()
    await click(a, '공유 링크 만들기')
    // Keep a copy of the public link separate from the new personal credential.
    await a.getByRole('dialog').waitFor({ state: 'hidden' })
    await click(a, '공유 링크')
    const guest = await tab(true)
    await guest.goto((await link.getAttribute('href'))!)
    await guest.getByLabel('이름', { exact: true }).fill('가상참여자')
    await click(guest, '내 문서 열기')
    await guest.getByText('가상참여자 님').waitFor()
    assert.ok(guest.url().endsWith('/s'))
    await snapshot(guest, 'sample-guest')
    assert.deepEqual(errors, [])
  },
)
