export type RichNode = {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string }[]
  content?: RichNode[]
}
export type SigningSection = {
  id: string
  title: string
  kind: 'consent' | 'acknowledgement'
  document: RichNode
}
export type SigningTemplate = { title: string; sections: SigningSection[]; version: number }
export type SigningProfile = {
  name: string
  phone: string
  courseName: string
  courseRound: string
  courseStart: string
  courseEnd: string
  courseId?: string
}
export const fieldLabels = {
  name: '이름',
  phone: '연락처',
  courseName: '과정·행사명',
  courseRound: '회차',
  courseStart: '시작일',
  courseEnd: '종료일',
  todaydate: '서명일',
  signature: '서명·도장',
} as const
export const signatureNames = [
  '단정한 펜 서명',
  '부드러운 붓 서명',
  '자연스러운 손글씨',
  '경쾌한 흘림 서명',
  '원형 도장',
  '타원형 도장',
  '가로 사각 도장',
  '전통 사각 도장',
]
export function formatPhone(phone: string) {
  return phone.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3')
}
export function dateKst(value: string | Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value))
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}
export function koreanDate(value: string | Date) {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dateKst(value)
  return d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1년 $2월 $3일')
}
export function koreanTime(value: string | Date) {
  return (
    koreanDate(value) +
    ' ' +
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value)) +
    ' (KST)'
  )
}
export function escapeHtml(value: unknown) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
}
export function renderNode(
  node: RichNode,
  profile: SigningProfile,
  date: string,
  signature?: string,
): string {
  const attrs = node.attrs || {},
    children = () => node.content?.map((n) => renderNode(n, profile, date, signature)).join('') || ''
  if (node.type === 'text') {
    let s = escapeHtml(node.text)
    for (const m of node.marks || []) {
      const t = ({ bold: 'strong', italic: 'em', underline: 'u', strike: 's' } as Record<string, string>)[
        m.type
      ]
      if (t) s = `<${t}>${s}</${t}>`
    }
    return s
  }
  if (node.type === 'mergeField') {
    const key = String(attrs.key)
    if (key === 'signature')
      return signature &&
        /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) &&
        signature.length <= 280000
        ? `<img class="esign-signature" alt="선택한 서명" src="${escapeHtml(signature)}">`
        : '<span class="esign-signature-placeholder">서명 예정</span>'
    return `<span class="esign-value">${escapeHtml(key === 'todaydate' ? koreanDate(date) : profile[key as keyof SigningProfile])}</span>`
  }
  if (node.type === 'image')
    return `<figure><img class="esign-document-image" alt="${escapeHtml(attrs.alt)}" src="${escapeHtml(attrs.src)}"></figure>`
  if (node.type === 'table') {
    const cells = node.content?.[0]?.content || []
    const columns = cells.reduce((sum, c) => sum + (Number(c.attrs?.colspan) || 1), 0)
    const widths = cells.flatMap((c) =>
      Array.isArray(c.attrs?.colwidth)
        ? (c.attrs.colwidth as number[])
        : Array(Number(c.attrs?.colspan) || 1).fill(0),
    )
    const total = widths.reduce((sum, w) => sum + w, 0)
    const colgroup =
      '<colgroup>' +
      Array.from(
        { length: columns },
        (_, i) =>
          '<col style="width:' +
          (total && widths.length === columns ? (100 * widths[i]) / total : 100 / columns) +
          '%">',
      ).join('') +
      '</colgroup>'
    return '<table>' + colgroup + '<tbody>' + children() + '</tbody></table>'
  }
  if (node.type === 'hardBreak') return '<br>'
  if (node.type === 'horizontalRule') return '<hr>'
  const tag =
    (
      {
        doc: 'div',
        paragraph: 'p',
        heading: 'h' + (Number(attrs.level) || 3),
        table: 'table',
        tableRow: 'tr',
        tableCell: 'td',
        tableHeader: 'th',
        bulletList: 'ul',
        orderedList: 'ol',
        listItem: 'li',
        blockquote: 'blockquote',
      } as Record<string, string>
    )[node.type] || 'div'
  const alignment = ['left', 'center', 'right'].includes(String(attrs.textAlign))
    ? ` style="text-align:${attrs.textAlign}"`
    : ''
  const spans =
    node.type === 'tableCell' || node.type === 'tableHeader'
      ? ` colspan="${Number(attrs.colspan) || 1}" rowspan="${Number(attrs.rowspan) || 1}"`
      : ''
  return `<${tag}${alignment}${spans}>${children() || (['paragraph'].includes(node.type) ? '<br>' : '')}</${tag}>`
}
export function renderSections(
  template: SigningTemplate,
  profile: SigningProfile,
  date: string,
  signature?: string,
) {
  return template.sections
    .map(
      (s) =>
        `<section class="esign-document" data-section="${escapeHtml(s.id)}"><h1>${escapeHtml(s.title)}</h1>${renderNode(s.document, profile, date, signature)}</section>`,
    )
    .join('')
}
export const documentCss = `.esign-document{font-family:EsignDocument,Arial,sans-serif;color:#182438;font-size:14px;line-height:1.75;overflow-wrap:anywhere}.esign-document h1{font-size:24px;text-align:center;margin:0 0 28px;line-height:1.5}.esign-document h2{font-size:20px}.esign-document h3{font-size:16px;margin:24px 0 12px;break-after:avoid}.esign-document p{margin:10px 0;orphans:3;widows:3}.esign-document table{border-collapse:collapse;width:100%;table-layout:fixed;margin:16px 0;font-size:12px;line-height:1.55}.esign-document th,.esign-document td{border:1px solid #667387;padding:6px;vertical-align:top;overflow-wrap:anywhere}.esign-document th{background:#f1f4f9;font-weight:bold}.esign-document td p,.esign-document th p{margin:3px 0}.esign-document tr{break-inside:avoid}.esign-document figure{margin:12px 0;text-align:center;break-inside:avoid}.esign-document-image{max-width:100%;max-height:340px;object-fit:contain}.esign-signature{display:inline-block;vertical-align:middle;object-fit:contain;width:100px;height:48px;margin:0 5px}.esign-signature-placeholder{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;min-width:100px;height:48px;border-bottom:1px dashed #97a5bb;color:#71819b;font-size:12px}.esign-document p:has(.esign-signature),.esign-document p:has(.esign-signature-placeholder){break-inside:avoid;break-before:avoid}.esign-document ul,.esign-document ol{padding-left:24px}.esign-document blockquote{border-left:3px solid #b9c6da;padding-left:15px;color:#53637a}@media print{.esign-document{font-size:10.5pt;line-height:1.65;break-before:page}.esign-document:first-child{break-before:auto}.esign-document h1{font-size:19pt;margin-bottom:18pt}.esign-document h3{font-size:12pt;margin-top:15pt}.esign-document table{font-size:8.5pt}.esign-document-image{max-height:195pt}.esign-signature{height:36pt;width:75pt}.esign-document p{margin:7pt 0}}`

export type State = 'pending' | 'completed' | 'cancelled' | 'expired' | 'declined'
export type PdfState = 'none' | 'building' | 'ready' | 'failed'
export type Event = { at: string; label: string; ip: string }
export interface Summary {
  id: string
  title: string
  profile: SigningProfile
  revision: number
  version: number
  createdAt: string
  status: State
  pdf: PdfState
  pdfHash?: string
  expiresAt: string
  signedAt?: string
  previous?: string
  supersededBy?: string
  reason: string
  externalId?: string
  url: string
  history: Event[]
  documentHash: string
}
export interface SignView {
  id: string
  template: SigningTemplate
  profile: SigningProfile
  day: string
  revision: number
  status: State
  pdf: PdfState
  pdfHash?: string
  documentHash: string
  expiresAt: string
  viewed: string[]
  confirmed: string[]
  verified: boolean
  challengeUntil?: number
  signedAt?: string
  demo: boolean
  demoCode?: string
  notice?: string
  storageApproved: boolean
}
const txt = (text: string): RichNode => ({ type: 'text', text })
const field = (key: string): RichNode => ({ type: 'mergeField', attrs: { key } })
const p = (...content: RichNode[]): RichNode => ({ type: 'paragraph', content })
export function newSection(
  id: string,
  title: string,
  body: string,
  kind: SigningSection['kind'] = 'acknowledgement',
): SigningSection {
  return {
    id,
    title,
    kind,
    document: {
      type: 'doc',
      content: [
        p(txt(body)),
        p(txt('과정·행사명  '), field('courseName')),
        p(txt('서명일  '), field('todaydate')),
        p(txt('이름  '), field('name'), txt('     '), field('signature')),
      ],
    },
  }
}
export const initial: SigningTemplate = {
  title: '교육 참여 서류',
  version: 1,
  sections: [
    newSection(
      'guide',
      '교육 참여 안내',
      '교육 일정과 참여 방법을 확인했습니다. 일정 변경이 필요한 경우 담당자에게 미리 연락하겠습니다.',
    ),
    newSection(
      'materials',
      '교육 자료 이용 동의',
      '제공받은 교육 자료는 학습 목적으로 사용하며, 다른 참여자의 개인 정보를 외부에 공개하지 않는 데 동의합니다.',
      'consent',
    ),
  ],
}
