import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { ArrowRight, KeyRound } from 'lucide-react'
import { documentCss } from '../shared/model'
import { Admin } from './Admin'
import { Signer } from './Signer'
import { Alert, api, Header, login, signing, token, useTask } from './common'
import './style.css'

function App() {
  const [ready, set] = useState(!!token()),
    [demo, mode] = useState(false)
  const task = useTask()
  useEffect(() => {
    api<{ demo: boolean }>('info')
      .then((v) => mode(v.demo))
      .catch(() => {})
  }, [])
  if (signing) return <Signer />
  if (ready) return <Admin demo={demo} />
  return (
    <>
      <Header demo={demo} />
      <main className="center box">
        <KeyRound className="success" />
        <h1>관리자 로그인</h1>
        <p>{demo ? '터미널에 표시된 관리자 링크를 열어주세요.' : '관리자 키로 서명함을 여세요.'}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            login(String(new FormData(e.currentTarget).get('key')))
            task.run(async () => {
              await api('admin/requests')
              set(true)
            })
          }}
        >
          <input
            type="password"
            name="key"
            aria-label="관리자 키"
            placeholder="관리자 키"
            autoComplete="off"
            required
          />
          <Alert text={task.error} />
          <button className="primary wide" disabled={task.busy}>
            서명함 열기 <ArrowRight />
          </button>
        </form>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <>
    <style>{documentCss}</style>
    <App />
  </>,
)
