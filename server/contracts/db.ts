import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Store } from '../store'
import { requireThat } from '../validate'

// Each tuple is authenticated as well as encrypted. The cross-space directory only
// maps high entropy credentials to the workspace and local record they authorize.
export class Vault {
  private db: DatabaseSync
  constructor(
    dir: string,
    readonly cipher: Store,
  ) {
    this.db = new DatabaseSync(join(dir, 'contracts.sqlite'))
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000')
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
    requireThat(version <= 1, '지원하지 않는 계약 DB 버전입니다.')
    if (!version)
      this.db.exec(`BEGIN IMMEDIATE;
     CREATE TABLE records(space TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,body BLOB NOT NULL, PRIMARY KEY(space,kind,id));
     CREATE INDEX by_space ON records(space,kind);
     PRAGMA user_version=1;
     COMMIT;`)
  }
  close() {
    this.db.close()
  }
  tx<T>(fn: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      if (value instanceof Promise) throw Error('async transaction')
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  private label(s: string, k: string, id: string) {
    return JSON.stringify(['contracts', s, k, id])
  }
  put(s: string, k: string, id: string, v: unknown) {
    this.db
      .prepare(
        'INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(space,kind,id) DO UPDATE SET body=excluded.body',
      )
      .run(s, k, id, this.cipher.seal(this.label(s, k, id), Buffer.from(JSON.stringify(v))))
  }
  del(s: string, k: string, id: string) {
    this.db.prepare('DELETE FROM records WHERE space=? AND kind=? AND id=?').run(s, k, id)
  }
  private decode<T>(s: string, k: string, row: Record<string, unknown>): T {
    return JSON.parse(this.cipher.open(this.label(s, k, String(row.id)), row.body as Uint8Array).toString())
  }
  find<T>(s: string, k: string, id: string) {
    const r = this.db.prepare('SELECT id,body FROM records WHERE space=? AND kind=? AND id=?').get(s, k, id)
    return r ? this.decode<T>(s, k, r) : undefined
  }
  get<T>(s: string, k: string, id: string) {
    const v = this.find<T>(s, k, id)
    requireThat(v, '항목을 찾을 수 없습니다.', 404)
    return v
  }
  list<T>(s: string, k: string, n = 1000, offset = 0) {
    return this.db
      .prepare('SELECT id,body FROM records WHERE space=? AND kind=? ORDER BY rowid DESC LIMIT ? OFFSET ?')
      .all(s, k, n, offset)
      .map((r) => this.decode<T>(s, k, r))
  }
}
