import { z } from 'zod'
import {
  overlaps,
  type Asset,
  type Form,
  type Item,
  type Member,
  type Audit,
  type Values,
  type Party,
} from '../../shared/contracts'
import { requireThat, signature } from '../validate'
import { hash } from '../store'

export const id = z.uuid()
export const line = (length: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(length)
    .regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
export const name = line(40)
export const days = z.number().int().min(1).max(90).default(7)
const fraction = z.number().min(0).max(1)
const index = z.number().int().min(0).max(11)
export const template = z.strictObject({
  title: line(100),
  asset: id,
  count: z.number().int().min(1).max(10),
  fields: z
    .array(
      z.strictObject({
        id,
        page: index,
        person: index,
        type: z.enum(['signature', 'stamp', 'text', 'date', 'check']),
        label: line(40),
        x: fraction,
        y: fraction,
        w: z.number().min(0.025).max(0.95),
        h: z.number().min(0.02).max(0.5),
      }),
    )
    .min(1)
    .max(80),
})
export function layout(form: Form, asset: Asset) {
  const { fields, count } = form
  for (const [i, f] of fields.entries()) {
    requireThat(
      f.person < count && asset.pages[f.page] && f.x + f.w <= 1.0000001 && f.y + f.h <= 1.0000001,
      '페이지와 입력란 위치를 확인하세요.',
    )
    requireThat(
      !fields.slice(0, i).some((a) => a.id === f.id || overlaps(a, f)),
      '입력란이 겹치거나 식별자가 중복됩니다.',
    )
  }
  for (let i = 0; i < count; i++)
    requireThat(
      fields.some((f) => f.person === i && ['stamp', 'signature'].includes(f.type)),
      i + 1 + '번 참여자의 서명 또는 도장 위치를 지정하세요.',
    )
}
const person = z.strictObject({
  name,
  phone: z
    .string()
    .regex(/^01[016789]\d{7,8}$/)
    .optional(),
})
export const issue = z.strictObject({
  key: id,
  form: id,
  title: line(100),
  days,
  mode: z.enum(['sequential', 'parallel']),
  groups: z.array(z.array(person).min(1).max(10)).min(1).max(100),
})
export const join = z.strictObject({ key: id, name })
export const campaign = z.strictObject({ form: id, days, limit: z.number().int().min(1).max(500), key: id })
export const member = z.strictObject({
  name,
  role: z.enum(['owner', 'editor', 'viewer']),
  days: z.number().int().min(1).max(365),
})
export const workspace = z.strictObject({ space: name, name })
export const change = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('cancel'), reason: line(150) }),
  z.strictObject({ action: z.literal('resend'), person: index, key: id }),
  z.strictObject({ action: z.literal('retry') }),
])
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('code'), digest }),
  z.strictObject({ action: z.literal('verify'), code: z.string().regex(/^\d{6}$/), digest }),
  z.strictObject({ action: z.literal('decline'), reason: line(150), digest }),
  z.strictObject({
    action: z.literal('sign'),
    agree: z.literal(true),
    digest,
    values: z.record(id, z.string().max(270000)),
  }),
])
export async function inputs(fields: Form['fields'], values: Values) {
  requireThat(Object.keys(values).length === fields.length, '배정된 입력란만 모두 채워주세요.')
  const result: Values = {}
  const images = new Map<string, string>()
  for (const f of fields) {
    const v = values[f.id]
    requireThat(v, '모든 입력란을 채워주세요.')
    if (f.type === 'signature' || f.type === 'stamp') {
      if (!images.has(v)) {
        requireThat(images.size < 10, '서로 다른 서명 이미지가 너무 많습니다.')
        images.set(v, await signature(v))
      }
      result[f.id] = images.get(v)!
    } else
      result[f.id] =
        f.type === 'date'
          ? z.iso.date().parse(v)
          : f.type === 'check'
            ? z.literal('yes').parse(v)
            : line(60).parse(v)
  }
  requireThat(JSON.stringify(result).length < 3000000, '서명 이미지가 너무 큽니다.')
  return result
}
export type Participant = Party & {
  token: string
  signed?: number
  opened?: number
  values?: Values
  challenge?: { until: number; session: string; attempts: number; digest: string }
  verified?: { session: string; until: number }
}
export type Contract = Omit<Item, 'people'> & {
  space: string
  people: Participant[]
  form: Form
  trail: Audit[]
  digest: string
  sourceHash: string
  previewHash: string
  notice: string
  demo: boolean
  job?: string
  jobAt?: number
  object?: string
}
export function fingerprint(d: Contract) {
  return hash(
    JSON.stringify([
      d.space,
      d.id,
      d.title,
      d.sourceHash,
      d.previewHash,
      d.form,
      d.people.map((p) => [p.name, p.phone || '']),
      d.created,
      d.until,
      d.mode,
      d.notice,
      d.demo,
    ]),
  )
}
export function checkTrail(d: Contract) {
  requireThat(fingerprint(d) === d.digest, '계약 정보가 일치하지 않습니다.', 409)
  let prev = d.digest
  for (const e of d.trail) {
    const { hash: sum, ...data } = e
    requireThat(prev === e.prev && sum === hash(JSON.stringify(data)), '감사기록을 검증할 수 없습니다.', 409)
    prev = sum
  }
  for (const [i, p] of d.people.entries()) {
    if (p.signed)
      requireThat(
        p.values &&
          d.trail.some(
            (e) =>
              e.event === '서명' &&
              e.detail === i + ':' + hash(JSON.stringify(p.values)) &&
              e.time === p.signed,
          ),
        '서명 기록 검증에 실패했습니다.',
        409,
      )
  }
}
export function permitted(m: Member, level: 'owner' | 'editor') {
  requireThat(m.role === 'owner' || m.role === level, '권한이 부족합니다.', 403)
}
