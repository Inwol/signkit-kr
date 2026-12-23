import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { initial, type SigningTemplate, type Summary } from '../shared/model'
import { requireThat } from './validate'

export const randomToken = () => randomBytes(32).toString('base64url')
export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
export const matches = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(hash(a), 'hex'), Buffer.from(hash(b), 'hex'))
export type RecordData = Omit<Summary, 'url'> & {
  token: string
  day: string
  viewed: string[]
  confirmed: string[]
  demo: boolean
  notice?: string
  storageApproved: boolean
  verification?: { at: string; ip: string; session: string }
  challenge?: { digest: string; until: number; attempts: number; key: string }
  style?: string
  image?: string
  userAgent?: string
  objectKey?: string
  job?: string
  jobAt?: number
}
export class Store {
  private db: DatabaseSync
  private cipherKey: Buffer
  private macKey: Buffer
  constructor(directory: string, secret: string) {
    requireThat(/^[A-Za-z0-9_-]{43}$/.test(secret), 'DATA_KEY 형식을 확인하세요.')
    const derive = (purpose: string) =>
      Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'base64url'), 'signkit-kr-v1', purpose, 32))
    this.macKey = derive('index')
    this.cipherKey = derive('content')
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(directory, 'store.sqlite'))
    this.db.exec(`
   PRAGMA journal_mode=WAL;
   PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS templates(version INTEGER PRIMARY KEY, body BLOB NOT NULL);
   CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, external TEXT, body BLOB NOT NULL);
   CREATE INDEX IF NOT EXISTS by_external ON requests(external);
   CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY, until INTEGER, hits INTEGER);
  `)
    if (!this.db.prepare('SELECT 1 FROM templates').get()) this.saveTemplate(initial)
    this.latest()
  }
  close() {
    this.db.close()
  }
  mac(s: string) {
    return createHmac('sha256', this.macKey).update(s).digest('hex')
  }
  seal(label: string, data: Buffer) {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', this.cipherKey, iv)
    c.setAAD(Buffer.from(label))
    const body = Buffer.concat([c.update(data), c.final()])
    return Buffer.concat([iv, c.getAuthTag(), body])
  }
  open(label: string, data: Uint8Array) {
    const c = createDecipheriv('aes-256-gcm', this.cipherKey, data.subarray(0, 12))
    c.setAAD(Buffer.from(label))
    c.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([c.update(data.subarray(28)), c.final()])
  }
  private encode(label: string, value: unknown) {
    return this.seal(label, Buffer.from(JSON.stringify(value)))
  }
  private decode<T>(label: string, value: unknown): T {
    return JSON.parse(this.open(label, value as Uint8Array).toString())
  }
  // Synchronous callbacks only. Network and image processing run outside the write lock.
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      if (result instanceof Promise) throw new Error('Async transaction')
      this.db.exec('COMMIT')
      return result
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  latest(version?: number): SigningTemplate {
    const row = version
      ? this.db.prepare('SELECT * FROM templates WHERE version=?').get(version)
      : this.db.prepare('SELECT * FROM templates ORDER BY version DESC LIMIT 1').get()
    requireThat(row, '서식 버전을 찾지 못했습니다.', 404)
    return this.decode('template:' + row.version, row.body)
  }
  saveTemplate(t: SigningTemplate) {
    this.db
      .prepare('INSERT INTO templates VALUES (?,?)')
      .run(t.version, this.encode('template:' + t.version, t))
  }
  put(r: RecordData) {
    this.db
      .prepare('INSERT INTO requests VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
      .run(
        r.id,
        hash(r.token),
        r.externalId ? this.mac('external:' + r.externalId) : null,
        this.encode('request:' + r.id, r),
      )
  }
  private unpack(row: Record<string, unknown> | undefined) {
    requireThat(row, '서명 요청을 찾을 수 없습니다.', 404)
    return this.decode<RecordData>('request:' + row.id, row.body)
  }
  get(id: string) {
    return this.unpack(this.db.prepare('SELECT id,body FROM requests WHERE id=?').get(id))
  }
  byToken(token: string) {
    const r = this.unpack(this.db.prepare('SELECT id,body FROM requests WHERE token=?').get(hash(token)))
    requireThat(matches(r.token, token), '서명 요청을 찾을 수 없습니다.', 404)
    return r
  }
  latestExternal(id: string) {
    const row = this.db
      .prepare('SELECT id,body FROM requests WHERE external=? ORDER BY rowid DESC LIMIT 1')
      .get(this.mac('external:' + id))
    return row ? this.unpack(row) : undefined
  }
  list(page: number) {
    return this.db
      .prepare('SELECT id,body FROM requests ORDER BY rowid DESC LIMIT 21 OFFSET ?')
      .all(page * 20)
      .map((row) => this.unpack(row))
  }
  limit(scope: string, count: number, period: number, now: number) {
    const key = this.mac('rate:' + scope)
    this.db.prepare('DELETE FROM throttle WHERE until<=?').run(now)
    const row = this.db
      .prepare('INSERT INTO throttle VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits')
      .get(key, now + period)
    requireThat(Number(row?.hits) <= count, '요청이 많습니다. 잠시 후 다시 시도하세요.', 429)
  }
}
