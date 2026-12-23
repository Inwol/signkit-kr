import { randomInt, randomUUID as uuid } from 'node:crypto'
import { hash, matches, randomToken } from '../store'
import { Problem, requireThat as need } from '../validate'
import type { Sms, Archive } from '../providers'
import type { Actor } from '../service'
import type {
  Asset,
  Form,
  Member,
  Campaign,
  Item,
  Info,
  View,
  Dashboard,
  Party,
  Mode,
} from '../../shared/contracts'
import { Vault } from './db'
import { Queue, type Adapter } from './delivery'
import { finish, raster, sample } from './pdf'
import * as rules from './rules'
import { checkTrail, permitted, type Contract } from './rules'
const day = 86400000
type Config = {
  origin: string
  demo: boolean
  root: string
  legacy: boolean
  sms?: Sms
  notice?: string
  archive: Archive
  now?: () => number
  event?: Adapter
  notify?: Adapter
  render?: typeof finish
}
type Ref = { space: string; id: string; person: number }
type Access = { space: string; id: string }
const missing = '링크가 만료되었거나 유효하지 않습니다.'
const active = (d: Contract, i: number) =>
  d.status === 'pending' &&
  !d.people[i].signed &&
  (d.mode === 'parallel' || d.people.slice(0, i).every((p) => p.signed))
export class Contracts {
  readonly queue: Queue
  private readonly clock: () => number
  constructor(
    readonly db: Vault,
    readonly cfg: Config,
  ) {
    this.clock = cfg.now || Date.now
    need(/^[\w-]{40,128}$/.test(cfg.root), 'WORKSPACE_TOKEN을 설정하세요.')
    if (!db.find('home', 'settings', 'space'))
      db.tx(() => {
        db.put('home', 'settings', 'space', cfg.demo ? '모래 스튜디오' : '내 워크스페이스')
        db.put('home', 'members', 'root', {
          id: 'root',
          name: '운영자',
          role: 'owner',
          space: 'home',
          until: 0,
        })
      })
    this.queue = new Queue(db, cfg.demo ? {} : cfg, this.clock)
  }
  private link(route: string, t: string) {
    return this.cfg.origin + '/' + route + '#' + t
  }
  private actor(m: Member) {
    return m.name + ' · ' + m.id
  }
  auth(key: string) {
    const a = matches(key, this.cfg.root)
      ? { space: 'home', id: 'root' }
      : this.db.find<Access>('_', 'credentials', hash(key))
    need(a, '사용자 키를 확인하세요.', 401)
    const m = this.db.get<Member>(a.space, 'members', a.id)
    need(!m.disabled && (!m.until || m.until > this.clock()), '사용자 키가 만료되었거나 해지됐습니다.', 401)
    return m
  }
  private grant(space: string, name: string, role: Member['role'], days: number) {
    const id = uuid(),
      key = randomToken()
    const m: Member = { id, name, role, until: this.clock() + days * day, space }
    this.db.put(space, 'members', id, m)
    this.db.put('_', 'credentials', hash(key), { space, id })
    return { member: m, key }
  }
  private once<T>(space: string, action: string, key: string, request: unknown, create: () => T): T {
    const k = action + ':' + key,
      digest = hash(JSON.stringify(request))
    const old = this.db.find<{ digest: string; result: T }>(space, 'once', k)
    if (old) {
      need(old.digest === digest, '이미 다른 요청에 사용한 키입니다.', 409)
      return old.result
    }
    const result = create()
    this.db.put(space, 'once', k, { digest, result })
    return result
  }
  async upload(m: Member, bytes: Buffer) {
    permitted(m, 'editor')
    const pages = await raster(bytes)
    const asset: Asset = { id: uuid(), sha256: hash(bytes), previewHash: hash(JSON.stringify(pages)), pages }
    this.db.tx(() => {
      this.db.put(m.space, 'assets', asset.id, asset)
      this.db.put(m.space, 'originals', asset.id, bytes.toString('base64'))
    })
    return asset
  }
  private asset(s: string, id: string) {
    const a = this.db.get<Asset>(s, 'assets', id)
    need(hash(JSON.stringify(a.pages)) === a.previewHash, '페이지 해시가 다릅니다.', 409)
    return a
  }
  save(m: Member, body: unknown) {
    permitted(m, 'editor')
    const data = rules.template.parse(body)
    const f: Form = { ...data, id: uuid(), created: this.clock() }
    rules.layout(f, this.asset(m.space, data.asset))
    this.db.put(m.space, 'forms', f.id, f)
    return f
  }
  async seed() {
    const m = this.auth(this.cfg.root)
    const a = await this.upload(m, await sample())
    for (const count of [1, 2]) {
      const fields = Array.from({ length: count }, (_, person) => [
        {
          id: uuid(),
          person,
          type: 'text',
          label: '이름',
          page: 0,
          x: 0.11 + person * 0.42,
          y: 0.65,
          w: 0.24,
          h: 0.04,
        },
        {
          id: uuid(),
          person,
          type: 'date',
          label: '확인일',
          page: 0,
          x: 0.11 + person * 0.42,
          y: 0.71,
          w: 0.24,
          h: 0.04,
        },
        {
          id: uuid(),
          person,
          type: person ? 'stamp' : 'signature',
          label: person ? '인수자 도장' : '전달자 서명',
          page: 0,
          x: 0.11 + person * 0.42,
          y: 0.77,
          w: 0.24,
          h: 0.09,
        },
      ]).flat()
      const f = this.save(m, {
        title: count === 2 ? '작업물 인수 확인서' : '개별 작업 확인서',
        asset: a.id,
        count,
        fields,
      })
      if (count === 2)
        this.issue(
          m,
          {
            key: uuid(),
            title: f.title,
            form: f.id,
            mode: 'sequential',
            groups: [[{ name: '한예시' }, { name: '윤가상' }]],
          },
          'demo',
        )
    }
  }
  private event(d: Contract, by: string, event: string, ip: string, detail = '', time = this.clock()) {
    const data = { time, by, event, ip, detail, prev: d.trail.at(-1)?.hash || d.digest }
    d.trail.push({ ...data, hash: hash(JSON.stringify(data)) })
    this.queue.add('event', { space: d.space, document: d.id, event, at: time })
  }
  private invite(d: Contract, i: number) {
    const p = d.people[i]
    this.queue.add('notify', {
      event: '서명 요청',
      space: d.space,
      document: d.id,
      person: i,
      phone: p.phone,
      url: this.link('s', p.token),
      at: this.clock(),
    })
  }
  flush() {
    return this.queue.flush((e) => {
      const d = this.db.get<Contract>(e.space, 'contracts', e.document)
      return (
        e.person !== undefined &&
        d.until > this.clock() &&
        active(d, e.person) &&
        this.link('s', d.people[e.person].token) === e.url
      )
    })
  }
  private item(d: Contract, links = false): Item {
    return {
      id: d.id,
      title: d.title,
      status: d.status,
      mode: d.mode,
      created: d.created,
      until: d.until,
      archive: d.archive,
      pdfHash: d.pdfHash,
      people: d.people.map((p, i) => ({
        name: p.name,
        signed: p.signed,
        opened: p.opened,
        active: active(d, i),
        url: links && active(d, i) ? this.link('s', p.token) : undefined,
      })),
    }
  }
  private info(d: Contract, links = false): Info {
    checkTrail(d)
    return {
      ...this.item(d, links),
      sourceHash: d.sourceHash,
      previewHash: d.previewHash,
      digest: d.digest,
      trail: d.trail,
      form: d.form.id,
      fields: d.form.fields,
      people: this.item(d, links).people.map((p, i) => ({
        ...p,
        phone: d.people[i].phone ? '***' : undefined,
      })),
    }
  }
  private store(d: Contract) {
    checkTrail(d)
    this.db.put(d.space, 'contracts', d.id, d)
    this.db.put(d.space, 'items', d.id, this.item(d))
  }
  private read(s: string, id: string) {
    const d = this.db.get<Contract>(s, 'contracts', id)
    checkTrail(d)
    if (d.status === 'pending' && d.until <= this.clock()) {
      d.status = 'expired'
      this.event(d, '시스템', '만료', '')
      this.store(d)
    }
    return d
  }
  private create(
    s: string,
    by: string,
    ip: string,
    f: Form,
    a: Asset,
    title: string,
    people: Party[],
    mode: Mode,
    until: number,
  ) {
    need(f.count === people.length, '템플릿 참여자 수와 일치해야 합니다.')
    need(this.cfg.demo || this.cfg.sms || !people.some((p) => p.phone), '문자 인증 어댑터를 먼저 설정하세요.')
    const id = uuid()
    const d: Contract = {
      id,
      space: s,
      title,
      mode,
      form: f,
      people: people.map((p, person) => {
        const token = randomToken()
        this.db.put('_', 'links', hash(token), { space: s, id, person })
        return { ...p, token }
      }),
      status: 'pending',
      archive: 'waiting',
      until,
      created: this.clock(),
      digest: '',
      notice: this.cfg.notice || '',
      demo: this.cfg.demo,
      sourceHash: a.sha256,
      previewHash: a.previewHash,
      trail: [],
    }
    d.digest = rules.fingerprint(d)
    this.event(d, by, '요청 생성', ip)
    this.store(d)
    d.people.forEach((_, i) => {
      if (active(d, i)) this.invite(d, i)
    })
    return id
  }
  issue(m: Member, body: unknown, ip: string) {
    permitted(m, 'editor')
    const b = rules.issue.parse(body),
      s = m.space
    const f = this.db.get<Form>(s, 'forms', b.form),
      a = this.asset(s, f.asset)
    need(
      new Set(b.groups.map((g) => JSON.stringify(g))).size === b.groups.length,
      '동일한 요청이 중복됩니다.',
      409,
    )
    const ids = this.db.tx(() =>
      this.once(s, 'issue', b.key, b, () =>
        b.groups.map((g) =>
          this.create(s, this.actor(m), ip, f, a, b.title, g, b.mode, this.clock() + day * b.days),
        ),
      ),
    )
    return ids.map((id) => this.item(this.read(s, id), true))
  }
  private campaign(token: string) {
    const r = this.db.find<Access>('_', 'public', hash(token))
    need(r, missing, 404)
    const c = this.db.get<Campaign>(r.space, 'campaigns', r.id)
    need(!c.closed && c.until > this.clock() && c.url === this.link('join', token), missing, 410)
    return { c, s: r.space }
  }
  private open(token: string, ip: string, body?: unknown) {
    const { c, s } = this.campaign(token)
    if (body === undefined) return { title: c.title, until: c.until, available: c.count < c.limit }
    const b = rules.join.parse(body)
    return this.db.tx(() =>
      this.once(s, 'join:' + c.id, b.key, b, () => {
        need(c.count < c.limit, '참여 인원이 마감됐습니다.', 410)
        const f = this.db.get<Form>(s, 'forms', c.form)
        const id = this.create(
          s,
          '공유 링크 · ' + c.id,
          ip,
          f,
          this.asset(s, f.asset),
          c.title,
          [{ name: b.name }],
          'parallel',
          c.until,
        )
        c.count++
        this.db.put(s, 'campaigns', c.id, c)
        return { url: this.item(this.read(s, id), true).people[0].url }
      }),
    )
  }
  private participant(token: string) {
    const ref = this.db.find<Ref>('_', 'links', hash(token))
    need(ref, missing, 404)
    const d = this.read(ref.space, ref.id),
      i = ref.person,
      p = d.people[i]
    need(
      p && matches(p.token, token) && d.until > this.clock() && ['pending', 'completed'].includes(d.status),
      missing,
      410,
    )
    need(
      d.demo === this.cfg.demo && d.notice === (this.cfg.notice || ''),
      '보관 조건이 바뀌었습니다. 재요청을 받으세요.',
      409,
    )
    need(p.signed || active(d, i), '앞 참여자가 서명한 후 열 수 있습니다.', 403)
    return { d, p, i }
  }
  private verified(p: Contract['people'][number], x: Actor) {
    return (
      !p.phone || !!(p.verified && p.verified.session === hash(x.session) && p.verified.until > this.clock())
    )
  }
  private view(token: string, x: Actor): View {
    const { d, p, i } = this.participant(token)
    const verified = this.verified(p, x)
    if (verified && !p.opened) {
      p.opened = this.clock()
      this.event(d, p.name, '열람', x.ip, String(i))
      this.store(d)
    }
    const asset = verified ? this.asset(d.space, d.form.asset) : null
    need(!asset || asset.previewHash === d.previewHash, '미리보기 해시가 다릅니다.', 409)
    return {
      id: d.id,
      name: p.name,
      title: d.title,
      person: i,
      until: d.until,
      digest: d.digest,
      fields: verified ? d.form.fields.filter((f) => f.person === i) : [],
      pages: asset?.pages || [],
      notice: d.notice,
      signed: !!p.signed,
      status: d.status,
      pdfHash: d.pdfHash,
      completed: d.people.filter((p) => p.signed).length,
      total: d.people.length,
      demo: d.demo,
      otp: !!p.phone,
      verified,
      locked: !verified,
      sourceHash: d.sourceHash,
      previewHash: d.previewHash,
    }
  }
  private async act(token: string, x: Actor, body: unknown) {
    const b = rules.action.parse(body)
    const current = () => {
      const info = this.participant(token)
      need(info.d.digest === b.digest, '요청 문서가 변경되었습니다.', 409)
      return info
    }
    const { d, p, i } = current(),
      now = this.clock(),
      session = hash(x.session)
    if (b.action === 'code' || b.action === 'verify') {
      need(p.phone, '문자 인증이 설정되지 않았습니다.')
      if (b.action === 'code') {
        need(!p.challenge || p.challenge.until <= now, '인증번호를 이미 요청했습니다.', 429)
        this.db.cipher.limit('v2:sms:' + p.phone, 6, 3600000, now)
        const code = String(randomInt(100000, 1000000))
        p.challenge = {
          until: now + 300000,
          digest: this.db.cipher.mac(token + session + code),
          session,
          attempts: 0,
        }
        this.event(d, p.name, '인증번호 요청', x.ip, String(i))
        this.store(d)
        if (!d.demo) {
          need(this.cfg.sms, '문자 인증 연결을 확인하세요.', 503)
          try {
            await this.cfg.sms({ to: p.phone, code, id: uuid() })
          } catch {
            throw new Problem('문자 전송 상태를 확인하세요. 5분 뒤 다시 시도하세요.', 502)
          }
        }
        return { demoCode: d.demo ? code : undefined }
      }
      const c = p.challenge
      need(
        c && c.until > now && c.attempts < 5 && session === c.session,
        '인증 세션 또는 유효 시간을 확인하세요.',
        403,
      )
      c.attempts++
      if (!matches(c.digest, this.db.cipher.mac(token + session + b.code))) {
        this.store(d)
        throw new Problem('인증번호가 일치하지 않습니다.', 403)
      }
      delete p.challenge
      p.verified = { until: now + 1800000, session }
      this.event(d, p.name, '코드 확인', x.ip, String(i))
      this.store(d)
      return this.view(token, x)
    }
    const authorize = () => {
      const r = current()
      need(!r.p.signed && active(r.d, r.i), '이미 처리된 서명입니다.', 409)
      need(this.verified(r.p, x) && r.p.opened, '인증과 열람을 먼저 완료하세요.', 403)
      return r
    }
    authorize()
    if (b.action === 'decline') {
      d.status = 'declined'
      this.event(d, p.name, '거절', x.ip, b.reason)
      this.store(d)
      return { declined: true }
    }
    const values = await rules.inputs(
      d.form.fields.filter((f) => f.person === i),
      b.values,
    )
    // Re-read after awaiting image processing. Cancellation, edits or simultaneous signers must win.
    const result = this.db.tx(() => {
      const { d, p, i } = authorize()
      p.values = values
      p.signed = this.clock()
      this.event(d, p.name, '서명', x.ip, i + ':' + hash(JSON.stringify(values)), p.signed)
      if (d.people.every((v) => v.signed)) {
        d.status = 'completed'
        this.event(d, '시스템', '서명 완료', '')
      } else if (d.mode === 'sequential') this.invite(d, i + 1)
      this.store(d)
      return d
    })
    if (result.status === 'completed') await this.archive(result.space, result.id)
    return this.view(token, x)
  }
  private async archive(s: string, id: string) {
    const d = this.read(s, id)
    need(
      d.status === 'completed' &&
        d.notice === (this.cfg.notice || '') &&
        d.archive !== 'ready' &&
        (!d.jobAt || this.clock() - d.jobAt > 180000),
      '보관 상태 또는 저장소 설정을 확인하세요.',
      409,
    )
    d.archive = 'processing'
    const job = uuid()
    d.job = job
    d.jobAt = this.clock()
    this.store(d)
    try {
      const bytes = await (this.cfg.render || finish)(
        this.info(d),
        this.asset(s, d.form.asset),
        Object.assign({}, ...d.people.map((p) => p.values)),
        d.demo,
        d.notice,
      )
      const label = 'v2:' + s + ':' + id
      const key = 'contract-' + job + '.bin'
      const saved = (await this.cfg.archive.put(key, this.db.cipher.seal(label, bytes))) || key
      need(
        hash(this.db.cipher.open(label, await this.cfg.archive.get(saved))) === hash(bytes),
        '저장 검증 실패',
      )
      const latest = this.read(s, id)
      if (latest.job !== job) return
      latest.archive = 'ready'
      latest.object = saved
      latest.pdfHash = hash(bytes)
      this.event(latest, '시스템', 'PDF 보관', '', latest.pdfHash)
      this.store(latest)
    } catch {
      const latest = this.read(s, id)
      if (latest.job !== job) return
      latest.archive = 'failed'
      delete latest.jobAt
      this.event(latest, '시스템', 'PDF 보관 실패', '')
      this.store(latest)
    }
  }
  private async pdf(d: Contract) {
    need(
      d.status === 'completed' && d.archive === 'ready' && d.object && d.pdfHash,
      '완료본이 아직 준비되지 않았습니다.',
      409,
    )
    const bytes = this.db.cipher.open('v2:' + d.space + ':' + d.id, await this.cfg.archive.get(d.object))
    need(hash(bytes) === d.pdfHash, '완료본 해시가 다릅니다.', 409)
    return bytes
  }

  private dashboard(m: Member, page: number): Dashboard {
    const s = m.space
    const items = this.db.list<Item>(s, 'items', 31, page * 30)
    return {
      space: this.db.get<string>(s, 'settings', 'space'),
      me: m,
      root: m.id === 'root',
      demo: this.cfg.demo,
      sms: !!this.cfg.sms || this.cfg.demo,
      legacy: this.cfg.legacy && m.id === 'root',
      forms: this.db.list<Form>(s, 'forms'),
      items: items
        .slice(0, 30)
        .map((i) => (i.status === 'pending' && i.until <= this.clock() ? this.item(this.read(s, i.id)) : i)),
      members: m.role === 'owner' ? this.db.list<Member>(s, 'members') : [],
      campaigns: m.role === 'viewer' ? [] : this.db.list<Campaign>(s, 'campaigns'),
      page,
      more: items.length > 30,
    }
  }
  async route(path: string, key: string, x: Actor, body?: unknown): Promise<unknown> {
    const get = body === undefined
    need(/^[\w-]{32,128}$/.test(key), '접근 키가 필요합니다.', 401)
    if (path === 'join') {
      this.db.cipher.limit('v2:join:' + x.ip, 80, 60000, this.clock())
      return this.open(key, x.ip, body)
    }
    if (path === 'sign' || path === 'sign/pdf') {
      need(/^[\w-]{32,128}$/.test(x.session), '브라우저 세션을 확인하세요.', 401)
      this.db.cipher.limit('v2:sign:' + key, 120, 60000, this.clock())
      if (path === 'sign') return get ? this.view(key, x) : this.act(key, x, body)
      need(get, '잘못된 요청입니다.')
      const { p, d } = this.participant(key)
      need(p.signed && this.verified(p, x), '확인이 필요합니다.', 403)
      return this.pdf(d)
    }
    const m = this.auth(key),
      s = m.space
    if (get && /^dashboard(\/\d{1,5})?$/.test(path)) return this.dashboard(m, Number(path.split('/')[1] || 0))
    if (!get && path === 'spaces') {
      need(m.id === 'root', '운영자만 공간을 만들 수 있습니다.', 403)
      const b = rules.workspace.parse(body)
      return this.db.tx(() => {
        const space = uuid()
        this.db.put(space, 'settings', 'space', b.space)
        return this.grant(space, b.name, 'owner', 365)
      })
    }
    if (!get && path === 'members') {
      permitted(m, 'owner')
      const b = rules.member.parse(body)
      return this.db.tx(() => this.grant(s, b.name, b.role, b.days))
    }
    const [kind, id, op, extra] = path.split('/')
    if (!get && kind === 'members' && op === 'revoke' && !extra) {
      permitted(m, 'owner')
      const member = this.db.get<Member>(s, 'members', rules.id.parse(id))
      need(member.id !== m.id, '자신의 키를 해지할 수 없습니다.')
      member.disabled = true
      this.db.put(s, 'members', id, member)
      return { revoked: true }
    }
    if (!get && path === 'assets') {
      need(Buffer.isBuffer(body), 'PDF 파일을 올려주세요.')
      return this.upload(m, body)
    }
    if (!get && path === 'sample') {
      permitted(m, 'editor')
      return this.upload(m, await sample())
    }
    if (get && kind === 'assets' && id && !extra) {
      const asset = this.asset(s, rules.id.parse(id))
      if (!op) return asset
      if (op === 'original') {
        const bytes = Buffer.from(this.db.get<string>(s, 'originals', id), 'base64')
        need(hash(bytes) === asset.sha256, '원본 해시 확인 실패', 409)
        return bytes
      }
    }
    if (!get && path === 'templates') return this.save(m, body)
    if (!get && path === 'requests') return this.issue(m, body, x.ip)
    if (!get && path === 'campaigns') {
      permitted(m, 'editor')
      const b = rules.campaign.parse(body)
      const f = this.db.get<Form>(s, 'forms', b.form)
      need(f.count === 1, '공유 링크에는 1인용 템플릿을 선택하세요.')
      const cid = this.db.tx(() =>
        this.once(s, 'campaign', b.key, b, () => {
          const token = randomToken(),
            id = uuid()
          const c: Campaign = {
            id,
            form: f.id,
            title: f.title,
            count: 0,
            limit: b.limit,
            until: this.clock() + day * b.days,
            url: this.link('join', token),
          }
          this.db.put(s, 'campaigns', id, c)
          this.db.put('_', 'public', hash(token), { space: s, id })
          return id
        }),
      )
      return this.db.get<Campaign>(s, 'campaigns', cid)
    }
    if (!get && kind === 'campaigns' && op === 'close' && !extra) {
      permitted(m, 'editor')
      const c = this.db.get<Campaign>(s, 'campaigns', rules.id.parse(id))
      c.closed = true
      this.db.put(s, 'campaigns', id, c)
      return { closed: true }
    }
    if (kind === 'requests' && id && !extra) {
      const d = this.read(s, rules.id.parse(id))
      if (get && !op) return this.info(d, m.role !== 'viewer')
      if (get && op === 'pdf') return this.pdf(d)
      if (get && op === 'verify') {
        const pdf = await this.pdf(d)
        const asset = this.asset(s, d.form.asset)
        need(
          asset.previewHash === d.previewHash &&
            hash(Buffer.from(this.db.get<string>(s, 'originals', asset.id), 'base64')) === d.sourceHash,
          '원본 검증 실패',
          409,
        )
        return { ok: true, sha256: hash(pdf), head: d.trail.at(-1)?.hash }
      }
      if (!get && !op) {
        permitted(m, 'editor')
        const b = rules.change.parse(body)
        if (b.action === 'retry') await this.archive(s, id)
        else {
          need(d.status === 'pending', '처리할 수 없는 문서입니다.', 409)
          this.db.tx(() => {
            if (b.action === 'cancel') {
              d.status = 'canceled'
              this.event(d, this.actor(m), '취소', x.ip, b.reason)
              this.store(d)
            } else
              this.once(s, 'resend', b.key, { id, ...b }, () => {
                const i = b.person,
                  p = d.people[i]
                need(p && active(d, i), '현재 서명 차례만 재발송할 수 있습니다.', 409)
                this.db.del('_', 'links', hash(p.token))
                p.token = randomToken()
                delete p.opened
                delete p.challenge
                delete p.verified
                this.db.put('_', 'links', hash(p.token), { space: s, id, person: i })
                this.event(d, this.actor(m), '링크 재발급', x.ip, String(i))
                this.invite(d, i)
                this.store(d)
                return true
              })
          })
        }
        return this.info(this.read(s, id), true)
      }
    }
    throw new Problem('잘못된 요청 경로입니다.', 404)
  }
}
