import { z } from 'zod'
import sharp from 'sharp'
import { fieldLabels, type RichNode, type SigningTemplate } from '../shared/model'

export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function requireThat(check: unknown, message: string, status = 400): asserts check {
  if (!check) throw new Problem(message, status)
}
const optionalDate = z.union([z.iso.date(), z.literal('')]).default('')
export const profile = z
  .object({
    name: z.string().trim().min(1).max(40),
    phone: z
      .string()
      .max(24)
      .transform((s) => s.replace(/[- ]/g, ''))
      .pipe(z.string().regex(/^01[016789]\d{7,8}$/)),
    courseName: z.string().trim().max(160).default(''),
    courseId: z.string().trim().max(80).default(''),
    courseRound: z.string().trim().max(30).default(''),
    courseStart: optionalDate,
    courseEnd: optionalDate,
  })
  .refine((p) => !p.courseStart || !p.courseEnd || p.courseEnd >= p.courseStart)
export const create = z.object({
  profile,
  externalId: z.string().trim().min(1).max(160).optional(),
  days: z.number().int().min(1).max(90).default(7),
})
export const reason = z.string().trim().min(2).max(300)
const title = z.string().trim().min(1).max(120)
const schema = z.object({
  title,
  version: z.number().int().positive(),
  sections: z
    .array(
      z.object({
        id: z.string().regex(/^[\w-]{1,60}$/),
        title,
        kind: z.enum(['consent', 'acknowledgement']),
        document: z.unknown(),
      }),
    )
    .min(1)
    .max(20),
})
const blocks = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'table',
  'blockquote',
  'horizontalRule',
  'image',
]
const inline = ['text', 'mergeField', 'hardBreak']
const children: Record<string, string[]> = {
  doc: blocks,
  paragraph: inline,
  heading: inline,
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  listItem: blocks,
  blockquote: blocks,
  table: ['tableRow'],
  tableRow: ['tableHeader', 'tableCell'],
  tableCell: blocks,
  tableHeader: blocks,
}
export function template(input: unknown): SigningTemplate {
  const parsed = schema.parse(input)
  const ids = new Set<string>()
  let nodes = 0
  const sections = parsed.sections.map((section) => {
    requireThat(!ids.has(section.id), '중복된 서류가 있습니다.')
    ids.add(section.id)
    const keys = new Set<string>()
    function clean(raw: any, allowed: string[], depth: number): RichNode {
      requireThat(
        depth < 20 && ++nodes < 7000 && raw && allowed.includes(raw.type),
        '지원하지 않는 문서 구조입니다.',
      )
      const type: string = raw.type,
        a = raw.attrs || {},
        n: RichNode = { type }
      if (type === 'text') {
        n.text = z.string().max(30000).parse(raw.text)
        n.marks = z
          .array(z.object({ type: z.enum(['bold', 'italic', 'underline', 'strike']) }))
          .max(4)
          .default([])
          .parse(raw.marks)
      }
      if (type === 'mergeField') {
        requireThat(
          typeof a.key === 'string' && Object.hasOwn(fieldLabels, a.key),
          '자동 입력 항목을 확인하세요.',
        )
        keys.add(a.key)
        n.attrs = { key: a.key }
      }
      if (type === 'heading' || type === 'paragraph') {
        n.attrs = { textAlign: ['left', 'right', 'center'].includes(a.textAlign) ? a.textAlign : 'left' }
        if (type === 'heading') n.attrs.level = [2, 3, 4].includes(a.level) ? a.level : 3
      }
      if (type === 'image') {
        requireThat(
          typeof a.src === 'string' &&
            a.src.length < 2800000 &&
            /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(a.src),
          '이미지는 2MB 이하의 PNG, JPEG, WebP 파일을 사용하세요.',
        )
        n.attrs = { src: a.src, alt: '첨부 이미지' }
      }
      if (type === 'tableCell' || type === 'tableHeader') {
        n.attrs = {
          colspan: z.number().int().min(1).max(24).default(1).parse(a.colspan),
          rowspan: z.number().int().min(1).max(100).default(1).parse(a.rowspan),
        }
        if (a.colwidth)
          n.attrs.colwidth = z.array(z.number().int().min(0).max(3000)).max(24).parse(a.colwidth)
      }
      if (children[type])
        n.content = z
          .array(z.unknown())
          .default([])
          .parse(raw.content)
          .map((c) => clean(c, children[type], depth + 1))
      return n
    }
    const document = clean(section.document, ['doc'], 0)
    requireThat(
      ['name', 'signature', 'todaydate'].every((k) => keys.has(k)),
      '모든 서류에 이름, 서명일, 서명·도장을 넣어주세요.',
    )
    return { ...section, document }
  })
  return { ...parsed, sections }
}
export async function signature(input: unknown) {
  const png = z
    .string()
    .max(270000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)
    .parse(input)
  try {
    const img = sharp(Buffer.from(png.split(',')[1], 'base64'), { limitInputPixels: 1280000 })
    const m = await img.metadata()
    if (m.format !== 'png' || m.width > 1600 || m.height > 800) throw new Error()
    const { data } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let ink = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 48 && Math.min(data[i], data[i + 1], data[i + 2]) < 180) ink++
    if (ink < 50) throw new Error()
    const result = await img.png().toBuffer()
    if (result.length > 200000) throw new Error()
    return 'data:image/png;base64,' + result.toString('base64')
  } catch {
    throw new Problem('서명이 비어 있거나 이미지 크기가 올바르지 않습니다.')
  }
}
