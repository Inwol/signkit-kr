import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as uuid, createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { Contracts } from '../server/contracts/service'
import { Vault } from '../server/contracts/db'
import { signedHook, type Event } from '../server/contracts/delivery'
import { raster } from '../server/contracts/pdf'
import type { Contract } from '../server/contracts/rules'
import { hash, randomToken, Store } from '../server/store'
import type { View, Item, Dashboard, Info, Campaign } from '../shared/contracts'
const ink =
  'data:image/png;base64,' +
  (
    await sharp({ create: { width: 60, height: 20, channels: 4, background: 'navy' } })
      .png()
      .toBuffer()
  ).toString('base64')
const token = (url: string) => url.split('#')[1]
const keys = (i: Item) => i.people.map((p) => p.url && token(p.url))
const signed = (v: View) => ({
  action: 'sign',
  digest: v.digest,
  agree: true,
  values: { [v.fields[0].id]: ink },
})
function fixture(t: TestContext, production = false) {
  const dir = mkdtempSync(join(tmpdir(), 'sk-contracts-')),
    secret = randomToken(),
    cipher = new Store(dir, secret),
    db = new Vault(dir, cipher)
  const root = randomToken(),
    x = { ip: '127.0.0.1', agent: 'test', session: randomToken() }
  let now = Date.now()
  const data = new Map<string, Buffer>(),
    events: Event[] = [],
    notifications: Event[] = []
  const cfg = {
    origin: 'http://127.0.0.1',
    now: () => now,
    root,
    legacy: false,
    demo: !production,
    archive: {
      async put(k: string, v: Buffer) {
        data.set(k, v)
      },
      async get(k: string) {
        return data.get(k)!
      },
    },
    render: async () => Buffer.from('synthetic PDF'),
    event: async (e: Event) => {
      events.push(e)
    },
    notify: async (e: Event) => {
      notifications.push(e)
    },
  }
  const app = new Contracts(db, cfg)
  t.after(() => {
    db.close()
    cipher.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const pages = [{ width: 400, height: 600, image: 'synthetic' }],
    asset = uuid()
  db.put('home', 'assets', asset, {
    id: asset,
    pages,
    sha256: hash('raw'),
    previewHash: hash(JSON.stringify(pages)),
  })
  db.put('home', 'originals', asset, Buffer.from('raw').toString('base64'))
  const m = app.auth(root)
  function make(count = 1) {
    return app.save(m, {
      title: '검토서',
      asset,
      count,
      fields: Array.from({ length: count }, (_, person) => ({
        id: uuid(),
        label: '서명',
        type: 'signature',
        page: 0,
        x: 0.1 + person * 0.4,
        y: 0.2,
        w: 0.25,
        h: 0.1,
        person,
      })),
    })
  }
  const f = make()
  const body = {
    form: f.id,
    title: '프로젝트 A',
    mode: 'sequential',
    key: uuid(),
    groups: [[{ name: '한예시' }]],
  }
  const send = (overrides: object = {}) => app.issue(m, { ...body, key: uuid(), ...overrides }, x.ip)[0]
  const call = <T = unknown>(path: string, b?: unknown, k = root, actor = x) =>
    app.route(path, k, actor, b) as Promise<T>
  const view = (k: string) => call<View>('sign', undefined, k)
  return {
    app,
    cfg,
    dir,
    secret,
    x,
    db,
    m,
    make,
    asset,
    f,
    body,
    send,
    call,
    view,
    root,
    data,
    notifications,
    events,
    advance: (ms: number) => (now += ms),
  }
}
test('워크스페이스 격리, 소유자·작성자·열람자 권한과 키 해지', async (t) => {
  const { call, send, f, body } = fixture(t)
  const d = send()
  const alt = await call<{ key: string }>('spaces', { name: '예시', space: '다른 공간' })
  assert.equal((await call<Dashboard>('dashboard', undefined, alt.key)).items.length, 0)
  for (const path of [
    'requests/' + d.id,
    'requests/' + d.id + '/pdf',
    'assets/' + f.asset,
    'assets/' + f.asset + '/original',
  ])
    await assert.rejects(call(path, undefined, alt.key), /찾을 수/)
  await assert.rejects(call('requests', body, alt.key), /찾을 수/)
  const reader = await call<{ key: string; member: { id: string } }>('members', {
    name: '읽기',
    role: 'viewer',
    days: 1,
  })
  assert.equal((await call<Info>('requests/' + d.id, undefined, reader.key)).people[0].url, undefined)
  await assert.rejects(call('requests', body, reader.key), /권한/)
  await assert.rejects(call('requests/' + d.id, { action: 'cancel', reason: '종료' }, reader.key), /권한/)
  const writer = await call<{ key: string }>('members', { name: '쓰기', role: 'editor', days: 1 })
  await assert.rejects(call('members', { name: '권한', role: 'owner', days: 1 }, writer.key), /권한/)
  await call('requests', body, writer.key)
  await call('members/' + reader.member.id + '/revoke', {})
  await assert.rejects(call('dashboard', undefined, reader.key), /해지/)
})
test('기한과 사용자 키 만료, 취소·거절은 모든 개인 링크 차단', async (t) => {
  const { call, send, view, advance } = fixture(t)
  const exp = await call<{ key: string }>('members', { name: '외부', role: 'viewer', days: 1 })
  const d = send({ days: 1 }),
    a = send(),
    b = send()
  await call('requests/' + a.id, { action: 'cancel', reason: '수정' })
  await assert.rejects(view(keys(a)[0]!))
  const k = keys(b)[0]!
  await call('sign', { action: 'decline', digest: (await view(k)).digest, reason: '보류' }, k)
  await assert.rejects(view(k))
  advance(86400000)
  await assert.rejects(view(keys(d)[0]!))
  await assert.rejects(call('dashboard', undefined, exp.key))
  assert.equal((await call<Info>('requests/' + d.id)).status, 'expired')
})
test('동일 요청 키의 재시도와 충돌, 대량 요청의 원자성', async (t) => {
  const { call, body } = fixture(t)
  const b = { ...body, groups: [[{ name: '예시가' }], [{ name: '예시나' }]] }
  const first = await call<Item[]>('requests', b)
  assert.equal(first.length, 2)
  assert.deepEqual(await call('requests', b), first)
  await assert.rejects(call('requests', { ...b, title: '변경' }), /다른 요청/)
  await assert.rejects(call('requests', { ...b, key: uuid(), groups: [...b.groups, b.groups.flat()] }))
  assert.equal((await call<Dashboard>('dashboard')).items.length, 2)
})
test('문서 위변조, 겹친 입력란, 배정 외 입력란 및 동의 누락 차단', async (t) => {
  const { db, send, call, view, f } = fixture(t)
  const d = send(),
    k = keys(d)[0]!,
    v = await view(k)
  const field = f.fields[0]
  await assert.rejects(
    call('templates', {
      asset: f.asset,
      title: f.title,
      count: 1,
      fields: [field, { ...field, id: uuid() }],
    }),
    /겹치/,
  )
  for (const b of [
    { digest: hash('tampered') },
    { agree: false },
    { values: { [uuid()]: ink } },
    { values: { [field.id]: 'data:fake' } },
  ])
    await assert.rejects(call('sign', { ...signed(v), ...b }, k))
  const row = db.get<Contract>('home', 'contracts', d.id)
  row.form.fields[0].x = 0.5
  db.put('home', 'contracts', d.id, row)
  await assert.rejects(view(k), /계약 정보/)
})
test('순차 요청은 다음 차례 전 접근 금지, 재발송이 이전 링크와 인증을 폐기', async (t) => {
  const { send, make, db, view, call } = fixture(t)
  const d = send({ form: make(2).id, groups: [[{ name: '가' }, { name: '나' }]] }),
    first = keys(d)[0]!
  const second = db.get<Contract>('home', 'contracts', d.id).people[1].token
  await assert.rejects(view(second), /앞 참여자/)
  const item = await call<Item>('requests/' + d.id, { action: 'resend', person: 0, key: uuid() })
  await assert.rejects(view(first))
  const key = keys(item)[0]!
  await call('sign', signed(await view(key)), key)
  assert.equal((await view(second)).completed, 1)
  await assert.rejects(call('sign/pdf', undefined, second))
})
test('동시 서명, 중복 제출 경합과 완료본·감사기록 훼손 검출', async (t) => {
  const { send, make, db, view, call, data } = fixture(t)
  const d = send({ mode: 'parallel', form: make(2).id, groups: [[{ name: '가' }, { name: '나' }]] })
  const [a, b] = keys(d) as string[]
  const va = await view(a),
    vb = await view(b)
  const result = await Promise.allSettled([
    call('sign', signed(va), a),
    call('sign', signed(vb), b),
    call('sign', signed(vb), b),
  ])
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 2)
  const path = 'requests/' + d.id
  assert.equal((await call<Info>(path)).archive, 'ready')
  assert.equal((await call<{ ok: boolean }>(path + '/verify')).ok, true)
  const raw = [...data.values()][0]
  raw[40] ^= 1
  await assert.rejects(call(path + '/verify'))
  const row = db.get<Contract>('home', 'contracts', d.id)
  row.trail[0].by = '수정'
  db.put('home', 'contracts', d.id, row)
  await assert.rejects(call(path), /감사기록/)
})
test('공개 링크별 개별 사본, 중복 접수·마감·정원 제한', async (t) => {
  const { f, call } = fixture(t)
  const c = await call<Campaign>('campaigns', { form: f.id, key: uuid(), limit: 2 }),
    k = token(c.url!)
  const b = { key: uuid(), name: '가상' }
  const a = await call('join', b, k)
  assert.deepEqual(await call('join', b, k), a)
  assert.notDeepEqual(await call('join', { key: uuid(), name: '다른이' }, k), a)
  await assert.rejects(call('join', { key: uuid(), name: '추가' }, k), /마감/)
  await call('campaigns/' + c.id + '/close', {})
  await assert.rejects(call('join', undefined, k))
})
test('코드와 인증을 브라우저에 연결하고 시간 초과 시 미리보기 차단', async (t) => {
  const { send, call, view, advance, x } = fixture(t)
  const k = keys(send({ groups: [[{ name: '전화', phone: '01000000000' }]] }))[0]!,
    v = await view(k)
  assert.equal(v.pages.length, 0)
  const code = { action: 'code', digest: v.digest }
  const r = await call<{ demoCode: string }>('sign', code, k)
  const b = { ...code, action: 'verify', code: r.demoCode }
  await assert.rejects(call('sign', b, k, { ...x, session: randomToken() }))
  await call('sign', b, k)
  assert.equal((await view(k)).verified, true)
  await assert.rejects(call('sign', b, k))
  advance(1800000)
  assert.equal((await view(k)).verified, false)
})
test('암호화 보관 실패 뒤 서명 없이 다시 시도', async (t) => {
  const { send, view, call, cfg } = fixture(t)
  const d = send(),
    k = keys(d)[0]!,
    path = 'requests/' + d.id
  const put = cfg.archive.put
  cfg.archive.put = async () => {
    throw Error('storage')
  }
  await call('sign', signed(await view(k)), k)
  assert.equal((await call<Info>(path)).archive, 'failed')
  cfg.archive.put = put
  assert.equal((await call<Info>(path, { action: 'retry' })).archive, 'ready')
})
test('이벤트에서 링크·번호를 제외하고 폐기된 알림은 전달하지 않음', async (t) => {
  const { app, send, call, events, notifications } = fixture(t, true)
  const d = send()
  await call('requests/' + d.id, { action: 'resend', person: 0, key: uuid() })
  await app.flush()
  assert.equal(notifications.length, 1)
  assert.equal(events.length, 2)
  assert.ok(events.every((e) => !e.url && !e.phone))
  assert.notEqual(notifications[0].url, d.people[0].url)
})
test('웹훅 전송 본문과 서명을 모의 수신기로 대조', async () => {
  const secret = randomToken()
  const sender = signedHook('https://example.invalid/hook', secret, async (_, init) => {
    const h = new Headers(init?.headers)
    assert.equal(
      h.get('x-signkit-signature'),
      createHmac('sha256', secret)
        .update(h.get('x-signkit-time') + '.' + init!.body)
        .digest('hex'),
    )
    return new Response(null, { status: 204 })
  })
  await sender({ id: uuid(), space: 'home', document: uuid(), at: Date.now(), event: '완료' })
})
test('손상, 과대, 동작 포함, 페이지 초과 PDF를 거부', async () => {
  await assert.rejects(raster(Buffer.alloc(5242881)))
  await assert.rejects(raster(Buffer.from('%PDF-1.7\n' + '0'.repeat(100) + '%%EOF')))
  const pdf = await PDFDocument.create()
  pdf.addPage()
  pdf.catalog.set(PDFName.of('OpenAction'), PDFString.of('not allowed'))
  await assert.rejects(raster(Buffer.from(await pdf.save())))
  pdf.catalog.delete(PDFName.of('OpenAction'))
  for (let i = 0; i < 12; i++) pdf.addPage()
  await assert.rejects(raster(Buffer.from(await pdf.save())))
})
test('기존 저장소에서 새 DB 생성 후 재시작 시 두 버전의 기록 유지', async (t) => {
  const { dir, secret, send, db } = fixture(t)
  const d = send()
  const old = db.cipher.latest()
  const cipher = new Store(dir, secret),
    vault = new Vault(dir, cipher)
  try {
    assert.equal(vault.get<Contract>('home', 'contracts', d.id).title, d.title)
    assert.deepEqual(cipher.latest(), old)
  } finally {
    vault.close()
    cipher.close()
  }
})
test('0.1 환경을 안전하게 마이그레이션하고 재실행해도 키가 바뀌지 않음', async (t) => {
  const { readFileSync, writeFileSync } = await import('node:fs')
  const { execFileSync } = await import('node:child_process')
  const { parseEnv } = await import('node:util')
  const dir = mkdtempSync(join(tmpdir(), 'sk-upgrade-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const file = join(dir, '.env'),
    key = randomToken(),
    old = randomToken()
  writeFileSync(file, 'DATA_KEY=' + key + '\nADMIN_TOKEN=' + old)
  const run = () =>
    execFileSync(process.execPath, [join(process.cwd(), 'scripts', 'migrate.mjs')], { cwd: dir })
  run()
  const env = parseEnv(readFileSync(file, 'utf8'))
  assert.equal(env.DATA_KEY, key)
  assert.equal(env.ADMIN_TOKEN, old)
  assert.equal(env.ENABLE_LEGACY, 'true')
  assert.ok(env.WORKSPACE_TOKEN?.length === 43 && env.WORKSPACE_TOKEN !== old)
  run()
  assert.deepEqual(parseEnv(readFileSync(file, 'utf8')), env)
})
