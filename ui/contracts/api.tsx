import { useState } from 'react'
import { CheckCircle2, Download as DownloadIcon, FileCheck2, PenTool } from 'lucide-react'
import { token, session, Alert, useTask } from '../common'
async function request(route: string, data?: unknown) {
  const upload = data instanceof File
  const res = await fetch('/api/v2/' + route, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': upload ? 'application/pdf' : 'application/json',
      Authorization: 'Bearer ' + token(),
      'X-Sign-Session': session,
    },
    body: upload ? data : data === undefined ? undefined : JSON.stringify(data),
    redirect: 'error',
    cache: 'no-store',
  })
  if (!res.ok) throw Error((await res.json()).error || '처리하지 못했습니다.')
  return res
}
export async function api<T = unknown>(route: string, data?: unknown): Promise<T> {
  return (await request(route, data)).json()
}
export const uid = () => crypto.randomUUID()
export const time = (n: number) =>
  new Date(n).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' })
export function Brand() {
  return (
    <strong className="brand">
      <i>
        <PenTool size={19} />
      </i>
      SignKit<span>KR</span>
    </strong>
  )
}
export function saveFile(bytes: Blob, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(bytes)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function checksum(file: Blob) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
export function Download({
  route,
  name,
  expected,
  original = false,
}: {
  route: string
  name: string
  expected: string
  original?: boolean
}) {
  const task = useTask(),
    [message, set] = useState('')
  async function check(file: Blob) {
    set('')
    if ((await checksum(file)) !== expected) throw Error('파일의 SHA-256이 기록과 다릅니다.')
    set('SHA-256 일치')
  }
  return (
    <div className="download">
      <div className="row wrap">
        <button
          className={original ? '' : 'primary'}
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              const file = await (await request(route)).blob()
              await check(file)
              saveFile(file, name + '.pdf')
            })
          }
        >
          <DownloadIcon />
          {original ? '원본 PDF' : '완료 PDF 받기'}
        </button>
        {!original && (
          <label className="filecheck">
            <FileCheck2 size={17} />내 파일 검증
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) task.run(() => check(file))
                e.target.value = ''
              }}
            />
          </label>
        )}
        {message && (
          <span className="good">
            <CheckCircle2 size={16} />
            {message}
          </span>
        )}
      </div>
      <Alert text={task.error} />
    </div>
  )
}
