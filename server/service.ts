import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { dateKst, signatureNames, type Summary, type SignView } from '../shared/model'
import { Store, randomToken, hash, matches, type RecordData } from './store'
import { create, reason, signature, template, requireThat, Problem } from './validate'
import { digest, renderPdf } from './pdf'
import type { Archive, Sms } from './providers'

type Settings = {
  origin: string
  demo: boolean
  cutoff?: boolean
  notice?: string
  sms: Sms
  archive: Archive
  now?: () => number
  render?: typeof renderPdf
}
export type Actor = { ip: string; agent: string; session: string }
const minute = 60000
export class Signing {
  constructor(
    readonly db: Store,
    readonly config: Settings,
  ) {}
  now() {
    return this.config.now?.() ?? Date.now()
  }
  private iso() {
    return new Date(this.now()).toISOString()
  }
  private event(r: RecordData, ip: string, label: string) {
    r.history.push({ at: this.iso(), ip, label })
  }
  private past(start: string) {
    return !!(this.config.cutoff && start && start < dateKst(this.iso()))
  }
  private refresh(r: RecordData) {
    if (r.status !== 'pending') return r
    if (Date.parse(r.expiresAt) <= this.now() || this.past(r.profile.courseStart)) {
      r.status = 'expired'
      delete r.challenge
      delete r.verification
      this.event(r, 'system', '요청 기한 종료')
      this.db.put(r)
    } else if (r.day !== dateKst(this.iso())) {
      r.day = dateKst(this.iso())
      r.confirmed = []
      r.viewed = []
      r.storageApproved = false
      delete r.challenge
      delete r.verification
      r.documentHash = digest(r, this.db.latest(r.version))
      this.event(r, 'system', '서명일 변경 · 서류 재확인 필요')
      this.db.put(r)
    }
    return r
  }
  private summary(r: RecordData): Summary {
    const {
      id,
      title,
      profile,
      revision,
      version,
      createdAt,
      status,
      pdf,
      pdfHash,
      expiresAt,
      signedAt,
      previous,
      supersededBy,
      reason,
      externalId,
      history,
      documentHash,
    } = this.refresh(r)
    return {
      id,
      title,
      profile,
      revision,
      version,
      createdAt,
      status,
      pdf,
      pdfHash,
      expiresAt,
      signedAt,
      previous,
      supersededBy,
      reason,
      externalId,
      history,
      documentHash,
      url: this.config.origin + '/sign#' + r.token,
    }
  }
  list(page: number) {
    const items = this.db.list(page)
    return { items: items.slice(0, 20).map((r) => this.summary(r)), more: items.length > 20 }
  }
  admin(id: string) {
    return this.summary(this.db.get(id))
  }
  saveTemplate(input: unknown) {
    const next = template(input)
    return this.db.transaction(() => {
      requireThat(
        this.db.latest().version === next.version,
        '다른 곳에서 서식이 수정됐습니다. 새로 고침 후 확인하세요.',
        409,
      )
      next.version++
      this.db.saveTemplate(next)
      return next
    })
  }
  private issue(input: z.infer<typeof create>, ip: string, why: string, previous?: RecordData) {
    requireThat(!this.past(input.profile.courseStart), '이미 시작한 과정에는 요청을 만들 수 없습니다.', 409)
    const t = this.db.latest()
    const row: RecordData = {
      id: randomUUID(),
      token: randomToken(),
      version: t.version,
      title: t.title,
      profile: input.profile,
      externalId: input.externalId,
      revision: (previous?.revision || 0) + 1,
      previous: previous?.id,
      reason: why,
      createdAt: this.iso(),
      day: dateKst(this.iso()),
      expiresAt: new Date(this.now() + input.days * 86400000).toISOString(),
      demo: this.config.demo,
      status: 'pending',
      pdf: 'none',
      documentHash: '',
      confirmed: [],
      viewed: [],
      history: [],
      storageApproved: false,
      notice: this.config.notice,
    }
    row.documentHash = digest(row, t)
    this.event(row, ip, '서명 요청 생성 · ' + why)
    this.db.put(row)
    return this.summary(row)
  }
  create(input: unknown, ip: string) {
    return this.db.transaction(() =>
      z
        .array(create)
        .min(1)
        .max(100)
        .parse(input)
        .map((item) => {
          const existing = item.externalId ? this.db.latestExternal(item.externalId) : undefined
          if (existing) {
            requireThat(
              JSON.stringify(existing.profile) === JSON.stringify(item.profile),
              '등록 정보가 다릅니다. 기존 요청을 확인하고 재발급하세요.',
              409,
            )
            return this.summary(existing)
          }
          return this.issue(item, ip, '최초 요청')
        }),
    )
  }
  revise(id: string, action: 'cancel' | 'reissue', body: any, ip: string) {
    const why = reason.parse(body.reason)
    return this.db.transaction(() => {
      const old = this.refresh(this.db.get(id))
      if (old.externalId)
        requireThat(
          this.db.latestExternal(old.externalId)?.id === id,
          '가장 최근 요청에서 다시 진행하세요.',
          409,
        )
      requireThat(!old.supersededBy, '이미 재발급된 요청입니다.', 409)
      if (old.status === 'pending') {
        old.status = 'cancelled'
        delete old.challenge
        delete old.verification
        this.event(old, ip, '요청 취소 · ' + why)
      } else requireThat(action === 'reissue', '대기 중인 요청만 취소할 수 있습니다.', 409)
      if (action === 'cancel') {
        this.db.put(old)
        return this.summary(old)
      }
      const next = this.issue(
        create.parse({ profile: body.profile ?? old.profile, days: body.days, externalId: old.externalId }),
        ip,
        why,
        old,
      )
      old.supersededBy = next.id
      this.event(old, ip, '후속 요청 생성 · ' + next.id)
      this.db.put(old)
      return next
    })
  }
  // An LMS calls this after a single enrollment is created, edited or closed.
  sync(raw: unknown, ip: string) {
    const item = z
      .object({
        externalId: z.string().trim().min(1).max(160),
        active: z.boolean(),
        profile: z.unknown().optional(),
        days: z.number().int().min(1).max(90).default(7),
      })
      .parse(raw)
    const existing = this.db.latestExternal(item.externalId)
    const entry = item.active ? create.parse(item) : undefined
    if (!entry || this.past(entry.profile.courseStart)) {
      if (existing && this.refresh(existing).status === 'pending') {
        this.revise(existing.id, 'cancel', { reason: entry ? '과정 시작일 경과' : '수강 등록 종료' }, ip)
      }
      return { required: false, request: null }
    }
    if (!existing) return { required: true, request: this.create([entry], ip)[0] }
    const row = this.refresh(existing)
    if (
      row.status === 'pending' &&
      (JSON.stringify(entry.profile) !== JSON.stringify(row.profile) ||
        row.version !== this.db.latest().version)
    ) {
      return {
        required: true,
        request: this.revise(row.id, 'reissue', { ...entry, reason: '등록 정보 또는 서식 변경' }, ip),
      }
    }
    return { required: row.status !== 'completed', request: this.summary(row) }
  }
  private verified(r: RecordData, actor: Actor) {
    return (
      !!r.verification &&
      Date.parse(r.verification.at) + 30 * minute > this.now() &&
      matches(r.verification.session, hash(actor.session))
    )
  }
  view(token: string, actor: Actor): SignView {
    const r = this.refresh(this.db.byToken(token))
    requireThat(Date.parse(r.expiresAt) > this.now(), '만료된 링크입니다.', 410)
    requireThat(r.demo === this.config.demo, '실행 모드가 다릅니다.', 403)
    requireThat(
      r.status === 'pending' || r.status === 'completed',
      '만료되었거나 종료된 서명 요청입니다.',
      410,
    )
    const {
      id,
      profile,
      day,
      revision,
      status,
      pdf,
      pdfHash,
      documentHash,
      expiresAt,
      viewed,
      confirmed,
      signedAt,
      demo,
      notice,
      storageApproved,
    } = r
    const template = this.db.latest(r.version)
    const exposed = { ...profile }
    if (!JSON.stringify(template.sections).includes('"key":"phone"'))
      exposed.phone = profile.phone.replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2')
    return {
      id,
      template,
      profile: exposed,
      day,
      revision,
      status,
      pdf,
      pdfHash,
      documentHash,
      expiresAt,
      viewed,
      confirmed,
      verified: this.verified(r, actor),
      challengeUntil: r.challenge?.until,
      signedAt,
      demo,
      notice,
      storageApproved,
    }
  }
  private pending(token: string, documentHash: string) {
    const r = this.refresh(this.db.byToken(token))
    requireThat(r.status === 'pending' && r.demo === this.config.demo, '종료된 서명 요청입니다.', 409)
    requireThat(
      r.notice === this.config.notice,
      '보관 안내가 변경됐습니다. 담당자에게 재발급을 요청하세요.',
      409,
    )
    requireThat(r.documentHash === documentHash, '문서가 변경되었습니다. 새로 고침 후 다시 확인하세요.', 409)
    return r
  }
  private async send(r: RecordData, ip: string) {
    const now = this.now()
    if (r.challenge && r.challenge.until > now)
      throw new Problem('이미 요청한 인증번호가 있습니다. 5분 후 다시 요청하세요.', 429)
    this.db.limit('sms:' + r.profile.phone, 6, 60 * minute, now)
    const code = String(randomInt(1000000)).padStart(6, '0'),
      key = randomUUID()
    r.challenge = {
      key,
      digest: this.db.mac([r.id, r.documentHash, key, code].join(':')),
      until: now + 5 * minute,
      attempts: 0,
    }
    delete r.verification
    this.event(r, ip, r.demo ? '연습용 인증번호 생성' : '인증 문자 발송 요청')
    this.db.put(r)
    if (r.demo) return code
    try {
      await this.config.sms({ to: r.profile.phone, code, id: key })
    } catch {
      throw new Problem(
        '발송 결과를 확인하지 못했습니다. 받은 번호로 인증하거나 5분 후 다시 요청하세요.',
        503,
      )
    }
  }
  async act(token: string, raw: unknown, actor: Actor) {
    const data = z
      .object({
        action: z.enum(['view', 'confirm', 'storage', 'send', 'verify', 'sign', 'decline']),
        documentHash: z.string(),
        section: z.string().optional(),
        code: z.string().max(20).optional(),
        style: z.number().int().min(0).max(8).optional(),
        image: z.string().optional(),
        agreed: z.boolean().optional(),
      })
      .parse(raw)
    let r = this.pending(token, data.documentHash)
    const t = this.db.latest(r.version)
    const ip = actor.ip
    let demoCode: string | undefined
    if (data.action === 'decline') {
      r.status = 'declined'
      delete r.challenge
      delete r.verification
      this.event(r, ip, '서명자가 요청 거절')
      this.db.put(r)
      return { status: 'declined' } as const
    }
    if (data.action === 'view' || data.action === 'confirm') {
      const section = t.sections.find((s) => s.id === data.section)
      requireThat(section, '서류가 없습니다.')
      if (data.action === 'view') {
        if (!r.viewed.includes(section.id)) {
          r.viewed.push(section.id)
          this.event(r, ip, section.title + ' 열람')
        }
      } else {
        requireThat(r.viewed.includes(section.id), '해당 서류를 먼저 열어주세요.')
        if (!r.confirmed.includes(section.id)) {
          r.confirmed.push(section.id)
          this.event(r, ip, section.title + (section.kind === 'consent' ? ' 동의' : ' 확인'))
        }
      }
      this.db.put(r)
    } else if (data.action === 'storage') {
      requireThat(r.notice && data.agreed, '보관 안내를 확인하세요.')
      if (!r.storageApproved) {
        r.storageApproved = true
        this.event(r, ip, '파일 보관 안내 확인 및 동의')
        this.db.put(r)
      }
    } else {
      requireThat(
        t.sections.every((s) => r.confirmed.includes(s.id)) && (!r.notice || r.storageApproved),
        '모든 서류의 확인과 동의를 마쳐주세요.',
        409,
      )
      if (data.action === 'send') demoCode = await this.send(r, ip)
      if (data.action === 'verify') {
        const c = r.challenge
        requireThat(
          c && c.until > this.now() && c.attempts < 5,
          '인증번호가 만료되었거나 시도 횟수를 초과했습니다.',
          409,
        )
        c.attempts++
        if (!matches(c.digest, this.db.mac([r.id, r.documentHash, c.key, data.code].join(':')))) {
          this.event(r, ip, '인증번호 불일치')
          this.db.put(r)
          throw new Problem('인증번호를 확인하세요.')
        }
        delete r.challenge
        r.verification = { at: this.iso(), ip, session: hash(actor.session) }
        this.event(r, ip, r.demo ? '연습용 코드 인증 완료' : '문자 인증 완료')
        this.db.put(r)
      }
      if (data.action === 'sign') {
        requireThat(data.agreed === true && data.style !== undefined, '서명과 일괄 적용 동의를 확인하세요.')
        requireThat(this.verified(r, actor), '문자 인증을 먼저 진행하세요.', 403)
        const png = await signature(data.image)
        // Image processing yields control. Re-read the request and bind it to this session.
        r = this.pending(token, data.documentHash)
        requireThat(
          this.verified(r, actor) && r.documentHash === digest(r, t),
          '문서 또는 인증 정보가 변경되었습니다.',
          409,
        )
        r.image = png
        r.style = signatureNames[data.style] ?? '직접 그린 서명'
        r.userAgent = actor.agent.slice(0, 384)
        r.status = 'completed'
        r.signedAt = this.iso()
        this.event(r, ip, r.style + ' 선택 · 모든 서명란에 적용 동의 및 서명 완료')
        this.db.put(r)
        await this.archive(r.id)
      }
    }
    return { ...this.view(token, actor), demoCode }
  }
  async archive(id: string) {
    const r = this.db.get(id)
    requireThat(r.status === 'completed', '완료된 문서만 보관할 수 있습니다.', 409)
    requireThat(
      r.notice === this.config.notice && (!r.notice || r.storageApproved),
      '보관 안내와 동의 이력을 확인하세요.',
      409,
    )
    requireThat(
      r.pdf !== 'ready' && (!r.jobAt || r.jobAt + 3 * minute < this.now()),
      '이미 보관했거나 처리 중입니다.',
      409,
    )
    const job = randomUUID()
    r.pdf = 'building'
    r.job = job
    r.jobAt = this.now()
    this.db.put(r)
    try {
      const pdf = await (this.config.render ?? renderPdf)(r, this.db.latest(r.version))
      const key = id + '-' + job + '.enc'
      const storedKey = (await this.config.archive.put(key, this.db.seal('pdf:' + id, pdf))) || key
      const saved = this.db.open('pdf:' + id, await this.config.archive.get(storedKey))
      if (hash(saved) !== hash(pdf)) throw new Error('Integrity')
      const current = this.db.get(id)
      if (current.job !== job) return
      current.pdfHash = hash(pdf)
      current.objectKey = storedKey
      current.pdf = 'ready'
      delete current.jobAt
      this.event(current, 'system', 'PDF 보관 및 무결성 확인 완료')
      this.db.put(current)
    } catch {
      const current = this.db.get(id)
      if (current.job !== job) return
      current.pdf = 'failed'
      delete current.jobAt
      this.event(current, 'system', 'PDF 생성 또는 보관 실패 · 재시도 필요')
      this.db.put(current)
    }
  }
  async download(id: string) {
    const r = this.db.get(id)
    requireThat(r.status === 'completed' && r.objectKey && r.pdfHash, '아직 PDF가 준비되지 않았습니다.', 409)
    const bytes = this.db.open('pdf:' + id, await this.config.archive.get(r.objectKey))
    requireThat(hash(bytes) === r.pdfHash, '파일 검증 실패', 500)
    return bytes
  }
}
