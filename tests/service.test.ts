import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { Signing, type Actor } from '../server/service'
import { randomToken, Store } from '../server/store'
import { initial, renderSections } from '../shared/model'
import { template, signature } from '../server/validate'
import { type Archive, webhook } from '../server/providers'

const profile = {
  name: '김가상',
  phone: '01000000002',
  courseName: '코딩 가상반',
  courseRound: '1',
  courseStart: '2030-01-02',
  courseEnd: '2030-01-31',
}
const actor: Actor = { ip: '127.0.0.1', agent: 'browser', session: randomToken() }
const image = async (background: string) =>
  'data:image/png;base64,' +
  (
    await sharp({ create: { width: 50, height: 50, channels: 4, background } })
      .png()
      .toBuffer()
  ).toString('base64')
function fixture(t: TestContext, custom: Partial<Signing['config']> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'signkit-test-'))
  const db = new Store(dir, randomToken())
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  let now = Date.parse('2030-01-01T12:00:00Z')
  const sent: string[] = []
  const data = new Map<string, Buffer>()
  const archive: Archive = {
    async put(key, bytes) {
      data.set(key, bytes)
    },
    async get(key) {
      return data.get(key)!
    },
  }
  const app = new Signing(db, {
    origin: 'http://127.0.0.1:3377',
    demo: false,
    now: () => now,
    archive,
    sms: async (m) => {
      sent.push(m.code)
    },
    render: async () => Buffer.from('simulated PDF'),
    ...custom,
  })
  const [row] = app.create([{ profile, externalId: 'enrollment-01' }], actor.ip)
  const token = row.url.split('#')[1]
  const act = (action: string, fields: object = {}, user = actor) =>
    app.act(token, { action, documentHash: row.documentHash, ...fields }, user)
  const confirm = async () => {
    for (const { id } of initial.sections) {
      await act('view', { section: id })
      await act('confirm', { section: id })
    }
  }
  const authorize = async () => {
    await confirm()
    await act('send')
    await act('verify', { code: sent.at(-1) })
  }
  return { dir, app, db, row, token, act, confirm, authorize, sent, data, tick: (ms: number) => (now += ms) }
}

test('다른 회차는 별도 요청이며 동일 등록은 한 번만 생성', (t) => {
  const { app, row } = fixture(t)
  const response = app.create(
    [
      { profile, externalId: 'enrollment-01' },
      { profile: { ...profile, courseRound: '2' }, externalId: 'enrollment-02' },
    ],
    actor.ip,
  )
  assert.equal(response[0].id, row.id)
  assert.notEqual(response[1].id, row.id)
  assert.throws(() =>
    app.create(
      [{ profile }, { profile: { ...profile, name: '변경' }, externalId: 'enrollment-01' }],
      actor.ip,
    ),
  )
  assert.equal(app.list(0).items.length, 2)
})
test('서식 버전 충돌과 재발급, 링크 취소', (t) => {
  const { app, row, token } = fixture(t)
  app.saveTemplate({ ...initial, title: '수정본' })
  assert.equal(app.view(token, actor).template.title, initial.title)
  assert.throws(() => app.saveTemplate(initial))
  const next = app.revise(row.id, 'reissue', { reason: '서식 변경' }, actor.ip)
  assert.equal(next.previous, row.id)
  assert.equal(next.revision, 2)
  assert.equal(next.version, 2)
  assert.throws(() => app.view(token, actor))
  assert.throws(() => app.revise(row.id, 'reissue', { reason: '중복' }, actor.ip))
  app.revise(next.id, 'cancel', { reason: '등록 철회' }, actor.ip)
  assert.throws(() => app.view(next.url.split('#')[1], actor))
})
test('확인 순서·저장 동의·중복 문자 발송 차단', async (t) => {
  const { act, confirm, sent } = fixture(t, { notice: '테스트 안내' })
  await assert.rejects(act('confirm', { section: 'guide' }))
  await assert.rejects(act('send'))
  await confirm()
  await assert.rejects(act('send'))
  await act('storage', { agreed: true })
  const res = await act('send')
  assert.equal('demoCode' in res && res.demoCode, undefined)
  await assert.rejects(act('send'))
  assert.equal(sent.length, 1)
  await assert.rejects(act('sign', { agreed: true, style: 0 }))
})
test('만료, 오입력 5회 제한과 일회용 인증', async (t) => {
  const { act, confirm, sent, tick } = fixture(t)
  await confirm()
  await act('send')
  for (let i = 0; i < 5; i++) await assert.rejects(act('verify', { code: 'wrong' }))
  await assert.rejects(act('verify', { code: sent[0] }))
  tick(301000)
  await act('send')
  tick(301000)
  await assert.rejects(act('verify', { code: sent[1] }))
  await act('send')
  await act('verify', { code: sent[2] })
  await assert.rejects(act('verify', { code: sent[2] }))
  tick(31 * 60000)
  await assert.rejects(act('sign', { agreed: true, style: 0, image: await image('black') }))
})
test('실패한 발송을 즉시 반복하지 않음', async (t) => {
  const { act, confirm } = fixture(t, {
    sms: async () => {
      throw Error('offline')
    },
  })
  await confirm()
  await assert.rejects(act('send'), /발송 결과/)
  await assert.rejects(act('send'), /이미 요청/)
})
test('자정 이후 재확인과 이전 해시 거절, 등록 기한 적용', async (t) => {
  const { app, token, act, confirm, tick } = fixture(t, { cutoff: true })
  await confirm()
  tick(4 * 3600000)
  await assert.rejects(act('send'), /변경/)
  assert.equal(app.view(token, actor).confirmed.length, 0)
  tick(24 * 3600000)
  assert.throws(() => app.view(token, actor))
  assert.throws(() => app.create([{ profile }], actor.ip))
})
test('거절 및 만료 후 다시 열 수 없음', async (t) => {
  const { app, token, act, tick } = fixture(t)
  await act('decline')
  assert.throws(() => app.view(token, actor))
  const [next] = app.create([{ profile, days: 1 }], actor.ip)
  tick(86400001)
  assert.throws(() => app.view(next.url.split('#')[1], actor))
})
test('다른 인증 세션 거절, 중복 서명 차단, 암호화된 파일과 원본 보존', async (t) => {
  const { app, db, dir, row, data, act, authorize } = fixture(t)
  await authorize()
  const fields = { image: await image('navy'), style: 8, agreed: true }
  await assert.rejects(act('sign', fields, { ...actor, session: randomToken() }))
  await assert.rejects(act('sign', { ...fields, agreed: false }))
  const results = await Promise.allSettled([act('sign', fields), act('sign', fields)])
  assert.equal(results.filter((v) => v.status === 'fulfilled').length, 1)
  assert.equal(app.admin(row.id).pdf, 'ready')
  assert.equal((await app.download(row.id)).toString(), 'simulated PDF')
  const bytes = data.values().next().value!
  assert.ok(!bytes.includes('simulated PDF'))
  app.revise(row.id, 'reissue', { reason: '새 요청' }, actor.ip)
  assert.equal(app.admin(row.id).status, 'completed')
  bytes[28] ^= 1
  await assert.rejects(app.download(row.id))
  for (const filename of readdirSync(dir)) {
    const raw = readFileSync(join(dir, filename))
    for (const v of [profile.name, profile.phone, row.url.split('#')[1]]) assert.equal(raw.includes(v), false)
  }
  assert.throws(() => db.open('other', db.seal('document', Buffer.from('value'))))
})
test('PDF 실패 후 서명을 반복하지 않고 다시 보관', async (t) => {
  let attempts = 0
  const { app, act, row, authorize } = fixture(t, {
    render: async () => {
      if (!attempts++) throw Error('busy')
      return Buffer.from('ok')
    },
  })
  await authorize()
  await act('sign', { image: await image('black'), style: 3, agreed: true })
  const first = app.admin(row.id)
  assert.equal(first.status, 'completed')
  assert.equal(first.pdf, 'failed')
  await app.archive(row.id)
  assert.equal(app.admin(row.id).signedAt, first.signedAt)
  assert.equal(app.admin(row.id).pdf, 'ready')
  await assert.rejects(app.archive(row.id))
})
test('문서와 서명 입력 검증, 외부 이미지와 원격 HTTP 차단', async () => {
  const copy = structuredClone(initial)
  copy.sections[0].document.content!.push({ type: 'image', attrs: { src: 'https://example.invalid/image' } })
  assert.throws(() => template(copy))
  copy.sections[0].document.content = []
  assert.throws(() => template(copy))
  const html = renderSections(initial, { ...profile, name: '<서명자>' }, '2030-01-01')
  assert.ok(html.includes('&lt;서명자&gt;'))
  assert.throws(() => webhook('http://example.invalid', 'test'))
  await assert.rejects(signature(await image('white')))
})

test('LMS 등록 변경 시 대기 요청 교체 및 등록 종료 시 링크 차단', (t) => {
  const { app, row, token } = fixture(t)
  const body = { externalId: 'enrollment-01', profile, active: true }
  assert.equal(app.sync(body, actor.ip).request?.id, row.id)
  const changed = { ...body, profile: { ...profile, phone: '01000000003' } }
  const next = app.sync(changed, actor.ip).request!
  assert.equal(app.admin(row.id).supersededBy, next.id)
  assert.throws(() => app.view(token, actor))
  assert.equal(next.revision, 2)
  assert.equal(app.sync(changed, actor.ip).request?.id, next.id)
  assert.equal(app.sync({ active: false, externalId: body.externalId }, actor.ip).required, false)
  assert.equal(app.admin(next.id).status, 'cancelled')
})
test('등록번호가 없는 요청도 가장 최근 차수에서만 재발급', (t) => {
  const { app } = fixture(t)
  const [first] = app.create([{ profile }], actor.ip)
  app.revise(first.id, 'reissue', { reason: '정정 요청' }, actor.ip)
  assert.throws(() => app.revise(first.id, 'reissue', { reason: '이중 발급' }, actor.ip))
})
test('Drive 저장 시 파일 ID로 재조회하고 암호문만 전달', async (t) => {
  const { driveArchive } = await import('../server/providers')
  let uploads = 0,
    bytes = new Uint8Array()
  const archive = driveArchive(
    { folderId: 'demo', clientId: 'id', clientSecret: 'secret', refreshToken: 'refresh' },
    async (url, opts) => {
      if (String(url).startsWith('https://oauth2.')) return Response.json({ access_token: 'token' })
      if (opts?.method === 'POST') {
        uploads++
        const body = Buffer.from(opts.body as Uint8Array)
        assert.ok(!body.includes('simulated PDF'))
        const start =
          body.lastIndexOf('application/octet-stream\r\n\r\n') + 'application/octet-stream\r\n\r\n'.length
        bytes = new Uint8Array(body.subarray(start, body.lastIndexOf('\r\n--signkit_')))
        return Response.json({ id: 'stored_file' })
      }
      assert.match(String(url), /stored_file\?alt=media/)
      return new Response(bytes)
    },
  )
  const { app, row, act, authorize } = fixture(t, { archive })
  await authorize()
  await act('sign', { image: await image('blue'), agreed: true, style: 1 })
  assert.equal((await app.download(row.id)).toString(), 'simulated PDF')
  assert.equal(uploads, 1)
})

test('보관 안내 변경은 기존 동의로 처리하지 않음', async (t) => {
  const { app, token, act } = fixture(t)
  assert.equal(app.view(token, actor).profile.phone, '010-****-0002')
  app.config.notice = '다른 보관 안내'
  await assert.rejects(act('view', { section: 'guide' }), /재발급/)
})

test('S3 호환 저장소는 조건부 쓰기와 동일한 객체 키 사용', async (t) => {
  const { S3Client, PutObjectCommand, GetObjectCommand } = await import('@aws-sdk/client-s3')
  const { objectArchive } = await import('../server/providers')
  const received: unknown[] = []
  t.mock.method(S3Client.prototype, 'send', async (cmd: unknown) => {
    received.push(cmd)
    if (cmd instanceof GetObjectCommand)
      return { Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } }
    return {}
  })
  const target = objectArchive('test-bucket', 'auto', 'https://example.invalid')
  await target.put('file.enc', Buffer.from([1, 2, 3]))
  assert.deepEqual(await target.get('file.enc'), Buffer.from([1, 2, 3]))
  assert.ok(received[0] instanceof PutObjectCommand)
  assert.equal(received[0].input.IfNoneMatch, '*')
  assert.equal(received[0].input.Key, 'signkit/file.enc')
  assert.ok(received[1] instanceof GetObjectCommand)
  assert.equal(received[1].input.Key, received[0].input.Key)
})
