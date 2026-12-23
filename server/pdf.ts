import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import {
  renderSections,
  escapeHtml as h,
  documentCss,
  koreanTime,
  type SigningTemplate,
} from '../shared/model'
import { hash, type RecordData } from './store'

export const digest = (r: RecordData, t: SigningTemplate) =>
  hash(
    JSON.stringify([
      r.id,
      r.revision,
      t.version,
      t.title,
      r.day,
      r.notice || '',
      t.sections.map((s) => [s.id, s.kind]),
      r.profile,
      renderSections(t, r.profile, r.day),
    ]),
  )
export async function renderPdf(r: RecordData, t: SigningTemplate) {
  if (!r.image || !r.signedAt || !r.verification || digest(r, t) !== r.documentHash)
    throw new Error('Document mismatch')
  const font = await readFile('dist/EsignDocument.woff2', 'base64')
  const rows = [
    ['문서', t.title],
    ['문서 번호', r.id],
    ['서식 버전 / 요청 차수', t.version + ' / ' + r.revision],
    ['이전 요청', r.previous || '없음'],
    ['요청 사유', r.reason],
    ['서명자', r.profile.name],
    ['연락처', r.profile.phone],
    ['인증 방식', r.demo ? '연습용 코드 · 문자 발송 없음' : '휴대전화 문자 인증'],
    ['인증 시각', koreanTime(r.verification.at)],
    ['인증 IP', r.verification.ip],
    ['서명 시각', koreanTime(r.signedAt)],
    ['서명 형태', r.style],
    ['브라우저', r.userAgent],
    ['서명 전 문서 SHA-256', r.documentHash],
    ['서명 이미지 SHA-256', hash(Buffer.from(r.image.split(',')[1], 'base64'))],
  ]
  const audit = `<section class="esign-document"><h1>전자서명 감사기록</h1><table>${rows.map(([k, v]) => '<tr><th style="width:27%">' + h(k) + '</th><td>' + h(v) + '</td></tr>').join('')}</table>
 ${r.notice ? '<h3>파일 보관 안내 및 동의</h3><p>' + h(r.notice) + '</p>' : ''}
 <h3>확인한 서류</h3><ul>${t.sections.map((s) => '<li>' + h(s.title) + ' · ' + (s.kind === 'consent' ? '동의' : '확인') + '</li>').join('')}</ul>
 <h3>서명까지의 진행 이력</h3><table>${r.history
   .filter((e) => e.at <= r.signedAt!)
   .map(
     (e) =>
       '<tr><td>' + h(koreanTime(e.at)) + '</td><td>' + h(e.label) + '</td><td>' + h(e.ip) + '</td></tr>',
   )
   .join('')}</table></section>`
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><style>@font-face{font-family:EsignDocument;src:url(data:font/woff2;base64,${font})} @page{size:A4;margin:17mm 15mm 20mm}body{margin:0}*{box-sizing:border-box}${documentCss} td{word-break:break-all}</style><body>${renderSections(t, r.profile, r.day, r.image)}${audit}</body></html>`
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ javaScriptEnabled: false })
    await page.route('**/*', (route) => route.abort())
    await page.setContent(html, { waitUntil: 'load', timeout: 20000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((im) => im.decode()))
    })
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#586375">SignKit KR · ${r.demo ? 'DEMO / ' : ''}${h(r.id)} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
    })
  } finally {
    await browser.close()
  }
}
