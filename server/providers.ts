import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { requireThat } from './validate'

export type Sms = (message: { to: string; code: string; id: string }) => Promise<void>
export type Archive = {
  put: (key: string, body: Buffer) => Promise<void | string>
  get: (key: string) => Promise<Buffer>
}
export function webhook(url: string, token: string): Sms {
  requireThat(url.startsWith('https://') && !!token, '운영 모드에는 HTTPS SMS_URL과 SMS_TOKEN이 필요합니다.')
  return async ({ to, code, id }) => {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({ to, body: '전자서명 인증번호 [' + code + ']를 5분 이내에 입력하세요.', id }),
    })
    if (!response.ok) throw new Error('SMS')
  }
}
export function localArchive(directory: string): Archive {
  const dir = join(directory, 'pdf')
  return {
    async put(key, body) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      await writeFile(join(dir, key), body, { flag: 'wx', mode: 0o600 })
    },
    get: (key) => readFile(join(dir, key)),
  }
}
export function objectArchive(bucket: string, region: string, endpoint?: string): Archive {
  requireThat(!endpoint || endpoint.startsWith('https://'), 'S3_ENDPOINT는 HTTPS 주소여야 합니다.')
  const client = new S3Client({ region, endpoint: endpoint || undefined })
  const object = (key: string) => ({ Bucket: bucket, Key: 'signkit/' + key })
  return {
    async put(key, body) {
      await client.send(
        new PutObjectCommand({
          ...object(key),
          IfNoneMatch: '*',
          Body: body,
          ContentType: 'application/octet-stream',
        }),
      )
    },
    async get(key) {
      const file = await client.send(new GetObjectCommand(object(key)))
      if (!file.Body) throw new Error('PDF not found')
      return Buffer.from(await file.Body.transformToByteArray())
    },
  }
}

// A private folder is provisioned by the operator. No sharing links are created.
export function driveArchive(
  options: { clientId: string; clientSecret: string; refreshToken: string; folderId: string },
  send: typeof fetch = fetch,
): Archive {
  const { clientId, clientSecret, refreshToken, folderId } = options
  requireThat(
    clientId && clientSecret && refreshToken && /^[A-Za-z0-9_-]+$/.test(folderId),
    'Google Drive 연결 설정을 확인하세요.',
  )
  async function request(url: string, init: RequestInit = {}) {
    const auth = await send('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }),
    })
    if (!auth.ok) throw new Error('Drive authentication failed')
    const { access_token } = (await auth.json()) as { access_token?: string }
    if (!access_token) throw new Error('Drive authentication failed')
    const res = await send(url, {
      ...init,
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
      headers: { ...init.headers, Authorization: 'Bearer ' + access_token },
    })
    if (!res.ok) throw new Error('Drive unavailable')
    return res
  }
  return {
    async put(key, bytes) {
      const boundary = 'signkit_' + crypto.randomUUID()
      const metadata = JSON.stringify({
        name: key,
        parents: [folderId],
        mimeType: 'application/octet-stream',
      })
      const start =
        '--' +
        boundary +
        '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        metadata +
        '\r\n--' +
        boundary +
        '\r\nContent-Type: application/octet-stream\r\n\r\n'
      const body = Buffer.concat([Buffer.from(start), bytes, Buffer.from('\r\n--' + boundary + '--\r\n')])
      const res = await request(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&supportsAllDrives=true',
        {
          method: 'POST',
          body: new Uint8Array(body),
          headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        },
      )
      const { id } = (await res.json()) as { id?: string }
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Drive returned no file ID')
      return id
    },
    async get(key) {
      const res = await request(
        'https://www.googleapis.com/drive/v3/files/' +
          encodeURIComponent(key) +
          '?alt=media&supportsAllDrives=true',
      )
      return Buffer.from(await res.arrayBuffer())
    },
  }
}
