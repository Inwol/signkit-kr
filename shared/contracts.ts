export const types = {
  signature: '서명',
  stamp: '도장',
  text: '텍스트',
  date: '날짜',
  check: '체크박스',
} as const
export const roles = { owner: '소유자', editor: '작성자', viewer: '열람자' } as const
export const states = {
  pending: '서명 중',
  completed: '완료',
  declined: '거절',
  canceled: '취소',
  expired: '만료',
} as const
export type Member = {
  space: string
  id: string
  name: string
  role: keyof typeof roles
  until: number
  disabled?: boolean
}
export type Party = { name: string; phone?: string }
export type Page = { width: number; height: number; image: string }
export type Field = {
  id: string
  person: number
  type: keyof typeof types
  label: string
  page: number
  x: number
  y: number
  w: number
  h: number
}
export type Form = {
  id: string
  title: string
  asset: string
  count: number
  fields: Field[]
  created: number
}
export type Asset = { id: string; sha256: string; previewHash: string; pages: Page[] }
export type Audit = {
  time: number
  by: string
  event: string
  ip: string
  detail: string
  prev: string
  hash: string
}
export type Mode = 'sequential' | 'parallel'
export type Values = Record<string, string>
export type Item = {
  id: string
  title: string
  status: keyof typeof states
  mode: Mode
  created: number
  until: number
  people: (Party & { url?: string; signed?: number; opened?: number; active: boolean })[]
  pdfHash?: string
  archive: 'waiting' | 'processing' | 'failed' | 'ready'
}
export type Info = Item & {
  trail: Audit[]
  digest: string
  sourceHash: string
  previewHash: string
  fields: Field[]
  form: string
}
export type Campaign = {
  id: string
  title: string
  form: string
  limit: number
  count: number
  until: number
  closed?: boolean
  url?: string
}
export type Dashboard = {
  space: string
  me: Member
  root: boolean
  forms: Form[]
  items: Item[]
  members: Member[]
  campaigns: Campaign[]
  demo: boolean
  sms: boolean
  legacy: boolean
  page: number
  more: boolean
}
export type View = {
  id: string
  name: string
  title: string
  person: number
  until: number
  digest: string
  fields: Field[]
  pages: Page[]
  notice?: string
  signed: boolean
  status: Item['status']
  pdfHash?: string
  completed: number
  total: number
  demo: boolean
  otp: boolean
  verified: boolean
  locked: boolean
  sourceHash: string
  previewHash: string
}
export const dimensions = {
  signature: [0.22, 0.071],
  stamp: [0.15, 0.091],
  date: [0.19, 0.043],
  text: [0.27, 0.045],
  check: [0.048, 0.036],
}
export function position(f: Field) {
  return { left: f.x * 100 + '%', top: f.y * 100 + '%', width: f.w * 100 + '%', height: f.h * 100 + '%' }
}
export function overlaps(a: Field, b: Field) {
  return a.page === b.page && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}
export function textSize(f: Field, page: Page, value: string) {
  return Math.min(
    0.021,
    ((f.h * page.height) / page.width) * 0.72,
    (f.w * 0.94) / Math.max(1, Array.from(value).length),
  )
}
