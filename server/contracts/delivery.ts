import { createHmac, randomUUID } from 'node:crypto'
import { requireThat } from '../validate'
import type { Vault } from './db'
export type Event = {
  id: string
  space: string
  document: string
  at: number
  event: string
  person?: number
  url?: string
  phone?: string
}
export type Adapter = (data: Event) => Promise<void>
type Job = { id: string; type: 'notify' | 'event'; data: Event; attempt: number; next: number }
export function signedHook(address: string, secret: string, send = fetch): Adapter {
  const url = new URL(address)
  requireThat(
    url.protocol === 'https:' && !url.username && !url.password && secret.length >= 32,
    'HTTPS 연결 주소와 32자 이상의 별도 비밀키를 설정하세요.',
  )
  return async (data) => {
    const ts = String(Date.now())
    const body = JSON.stringify(data)
    const sig = createHmac('sha256', secret)
      .update(ts + '.' + body)
      .digest('hex')
    const response = await send(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body,
      headers: {
        'content-type': 'application/json',
        'idempotency-key': data.id,
        'x-signkit-time': ts,
        'x-signkit-signature': sig,
      },
    })
    if (!response.ok) throw Error('delivery')
  }
}
export class Queue {
  private running = false
  constructor(
    private db: Vault,
    private adapters: { event?: Adapter; notify?: Adapter },
    private now: () => number,
  ) {}
  add(type: Job['type'], item: Omit<Event, 'id'>) {
    if (!this.adapters[type]) return
    const id = randomUUID()
    this.db.put('outbox', 'jobs', id, { id, type, data: { ...item, id }, attempt: 0, next: this.now() })
  }
  async flush(current: (e: Event) => boolean) {
    if (this.running) return
    this.running = true
    try {
      for (const j of this.db.list<Job>('outbox', 'jobs').reverse()) {
        const adapter = this.adapters[j.type]
        if (!adapter || j.next > this.now()) continue
        if (j.type === 'notify' && !current(j.data)) {
          this.db.del('outbox', 'jobs', j.id)
          continue
        }
        try {
          await adapter(j.data)
          this.db.del('outbox', 'jobs', j.id)
        } catch {
          j.attempt++
          j.next = this.now() + 10000 * 2 ** j.attempt
          if (j.attempt >= 6) {
            this.db.del('outbox', 'jobs', j.id)
            console.warn('SignKit delivery failed', j.id)
          } else this.db.put('outbox', 'jobs', j.id, j)
        }
      }
    } finally {
      this.running = false
    }
  }
}
