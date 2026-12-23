import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { Problem, requireThat } from '../validate'
import { hash } from '../store'
import { escapeHtml as h, koreanTime } from '../../shared/model'
import { textSize, type Page, type Asset, type Info, type Values } from '../../shared/contracts'

let busy = 0
export async function raster(bytes: Buffer): Promise<Page[]> {
  requireThat(
    bytes.length > 50 && bytes.length <= 5242880 && bytes.subarray(0, 5).toString() === '%PDF-',
    '5 MiB 이하의 PDF를 올려주세요.',
  )
  requireThat(busy < 2, '다른 문서를 처리하고 있습니다. 잠시 후 다시 시도하세요.', 429)
  busy++
  try {
    return await new Promise<Page[]>((resolve, reject) => {
      const proc = spawn(
        process.execPath,
        ['--max-old-space-size=320', fileURLToPath(new URL('./raster.mjs', import.meta.url))],
        { stdio: ['pipe', 'pipe', 'ignore'], env: {}, timeout: 20000, killSignal: 'SIGKILL' },
      )
      const chunks: Buffer[] = []
      let size = 0
      proc.stdout.on('data', (b: Buffer) => {
        size += b.length
        if (size > 17 * 1024 * 1024) proc.kill('SIGKILL')
        else chunks.push(b)
      })
      proc.on('error', reject)
      proc.stdin.on('error', () => {})
      proc.stdin.end(bytes)
      proc.on('close', (code) => {
        try {
          if (code !== 0) throw Error()
          const pages = JSON.parse(Buffer.concat(chunks).toString())
          if (!Array.isArray(pages) || !pages.length) throw Error()
          resolve(pages)
        } catch {
          reject(
            new Problem(
              '읽을 수 없는 PDF입니다. 암호·기존 서명·양식·주석·동작이 없는 1~12쪽 문서를 사용하세요.',
            ),
          )
        }
      })
    })
  } finally {
    busy--
  }
}
async function print(style: string, content: string) {
  const font = await readFile('dist/EsignDocument.woff2', 'base64')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ javaScriptEnabled: false })
    await page.route('**/*', (route) => route.abort())
    await page.setContent(
      '<!doctype html><html lang="ko"><meta charset="utf-8"><style>@font-face{font-family:Doc;src:url(data:font/woff2;base64,' +
        font +
        ')}*{box-sizing:border-box}body{margin:0;color:#17373f;font:11pt/1.6 Doc,sans-serif;word-break:break-all}' +
        style +
        '</style><body>' +
        content +
        '</body></html>',
      { timeout: 20000 },
    )
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => i.decode()))
    })
    return await page.pdf({ printBackground: true, preferCSSPageSize: true, tagged: false })
  } finally {
    await browser.close()
  }
}
export async function sample() {
  return print(
    '@page{size:A4;margin:0}main{padding:55pt}h1{font-size:30pt;letter-spacing:-1pt;margin:16pt 0}h3{margin-top:28pt;border-top:1pt solid #bccccc;padding-top:15pt}b{color:#007065}footer{position:absolute;bottom:55pt;left:55pt}',
    '<main><b>SIGNKIT KR &nbsp; / &nbsp; SAMPLE &nbsp; 01</b><h1>작업물 인수 확인서</h1><p>아래 작업물을 전달하고 검토한 결과를 기록합니다.</p><h3>01 &nbsp; 인수 범위</h3>프로젝트 소개 페이지의 시안과 최종 이미지 파일 한 묶음<h3>02 &nbsp; 확인 사항</h3>양측은 전달한 파일의 목록과 열람 가능 여부를 확인합니다.<br>보완이 필요한 내용은 별도로 협의합니다.<h3>03 &nbsp; 확인 및 서명</h3><p>전달자와 인수자는 아래에 서명합니다.</p><footer>SignKit KR &nbsp; · &nbsp; 체험용 예시 문서</footer></main>',
  )
}
export async function finish(info: Info, asset: Asset, values: Values, demo: boolean, notice?: string) {
  requireThat(hash(JSON.stringify(asset.pages)) === info.previewHash, '미리보기 검증 실패')
  let css =
    '@page{size:A4;margin:16mm}.sheet{position:relative;overflow:hidden;break-after:page}.paper{width:100%;height:100%}.val{position:absolute;display:flex;align-items:center;justify-content:center;white-space:pre;overflow:hidden;color:#142534;line-height:1}.val img{width:100%;height:100%;object-fit:contain}td{padding:5pt;border-bottom:1px solid #ddd}table{width:100%;font-size:9pt;border-collapse:collapse}tr{break-inside:avoid}code{font-size:9pt}'
  let body = ''
  for (const [index, page] of asset.pages.entries()) {
    css += '@page s' + index + '{size:' + page.width + 'pt ' + page.height + 'pt;margin:0}'
    body +=
      '<div class="sheet" style="page:s' +
      index +
      ';width:' +
      page.width +
      'pt;height:' +
      (page.height - 0.5) +
      'pt"><img class="paper" src="' +
      page.image +
      '">'
    for (const f of info.fields.filter((f) => f.page === index)) {
      const v = values[f.id]
      requireThat(v, '입력란이 비어 있습니다.')
      const image = f.type === 'signature' || f.type === 'stamp'
      const text = f.type === 'check' ? '✓' : v
      body +=
        '<div class="val" style="left:' +
        f.x * page.width +
        'pt;top:' +
        f.y * page.height +
        'pt;width:' +
        f.w * page.width +
        'pt;height:' +
        f.h * page.height +
        'pt;font-size:' +
        textSize(f, page, text) * page.width +
        'pt">' +
        (image
          ? '<img src="' + h(v) + '">'
          : f.type === 'check'
            ? '<svg viewBox="0 0 32 32" style="width:100%;height:100%"><path d="M5 17 L13 25 L28 7" fill="none" stroke="#17373f" stroke-width="4"/></svg>'
            : h(text)) +
        '</div>'
    }
    body += '</div>'
  }
  const rows = info.trail
    .map(
      (e) =>
        '<tr><td>' +
        h(koreanTime(new Date(e.time))) +
        '</td><td>' +
        h(e.by) +
        '</td><td>' +
        h(e.event) +
        '</td><td>' +
        h(e.ip) +
        '</td></tr>',
    )
    .join('')
  body +=
    '<h1>서명 기록' +
    (demo ? ' · 연습용' : '') +
    '</h1><h2>' +
    h(info.title) +
    '</h2>' +
    h(info.id) +
    '<p>원본 SHA-256<br><code>' +
    info.sourceHash +
    '</code><br>요청 SHA-256<br><code>' +
    info.digest +
    '</code></p><p>' +
    info.people
      .map(
        (p, i) =>
          i + 1 + '. ' + h(p.name) + ' · ' + (p.phone ? (demo ? '연습 코드' : '문자 코드') : '개인 링크'),
      )
      .join('<br>') +
    '</p>' +
    (notice ? '<p>' + h(notice) + '</p>' : '') +
    '<table>' +
    rows +
    '</table><p>기록 해시 · 서명 완료 시점<br><code>' +
    info.trail.at(-1)?.hash +
    '</code></p>'
  const pdf = await print(css, body)
  const parsed = await PDFDocument.load(pdf)
  requireThat(parsed.getPageCount() > asset.pages.length, 'PDF 페이지 확인 실패')
  return pdf
}
