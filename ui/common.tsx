import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Download, ExternalLink, PenTool, X } from 'lucide-react'
export const signing = location.pathname === '/sign'
const storageKey =
  location.pathname === '/s'
    ? 'v2:party'
    : location.pathname === '/join'
      ? 'v2:join'
      : document.documentElement.dataset.contracts
        ? 'v2:workspace'
        : signing
          ? 'sign-key'
          : 'admin-key'
const incoming = location.hash.slice(1)
if (incoming) {
  sessionStorage.setItem(storageKey, incoming)
  history.replaceState({}, '', location.pathname)
}
export const session = sessionStorage.getItem('sign-session') || crypto.randomUUID()
sessionStorage.setItem('sign-session', session)
export const token = () => sessionStorage.getItem(storageKey) || ''
export const login = (key: string) => sessionStorage.setItem(storageKey, key.trim())
export function logout() {
  sessionStorage.removeItem(storageKey)
  location.reload()
}
async function request(path: string, body?: unknown) {
  const res = await fetch('/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token(),
      'X-Sign-Session': session,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  })
  if (!res.ok) throw new Error((await res.json()).error || '처리하지 못했습니다.')
  return res
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  return (await request(path, body)).json()
}
export function useTask() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  async function run(fn: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '연결을 확인하세요.')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return { busy, run, error, clear: () => setError('') }
}
export function Alert({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="error">
      {text}
    </div>
  ) : null
}
export function Header({ children, demo }: { children?: ReactNode; demo: boolean }) {
  return (
    <header>
      <div className="bar">
        <strong className="brand">
          <i>
            <PenTool size={19} />
          </i>
          SignKit<span>KR</span>
        </strong>
        {demo && <span className="badge demo">연습 모드</span>}
        <div className="actions">{children}</div>
      </div>
    </header>
  )
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="row spread">
        <h2>{title}</h2>
        <button className="icon" aria-label="닫기" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Links({ url }: { url: string }) {
  const [copied, set] = useState(false),
    task = useTask()
  return (
    <div>
      <div className="row">
        <button
          className="primary grow"
          onClick={() =>
            task.run(async () => {
              await navigator.clipboard.writeText(url)
              set(true)
            })
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? '복사 완료' : '서명 링크 복사'}
        </button>
        <a className="btn" target="_blank" rel="noreferrer noopener" href={url}>
          열기
          <ExternalLink />
        </a>
      </div>
      <Alert text={task.error} />
      {task.error && <input readOnly value={url} onFocus={(e) => e.target.select()} />}
    </div>
  )
}
export function DownloadPdf({ id, admin = false }: { id: string; admin?: boolean }) {
  const task = useTask()
  return (
    <div>
      <button
        disabled={task.busy}
        className="primary"
        onClick={() =>
          task.run(async () => {
            const res = await request(admin ? 'admin/requests/' + id + '/pdf' : 'sign/pdf')
            const a = document.createElement('a')
            a.download = 'signed-' + id + '.pdf'
            a.href = URL.createObjectURL(await res.blob())
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 30000)
          })
        }
      >
        <Download />
        서명본 PDF 받기
      </button>
      <Alert text={task.error} />
    </div>
  )
}
