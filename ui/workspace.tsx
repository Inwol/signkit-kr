import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import {
  FileStack,
  PanelTop,
  RefreshCw,
  Plus,
  Link2,
  Users,
  ArrowRight,
  LogOut,
  Search,
  Files,
  ChevronRight,
  PenTool,
  KeyRound,
} from 'lucide-react'
import { login, logout, token, Alert, Links, useTask } from './common'
import { Guest, Join } from './contracts/Guest'
import { roles, states, type Info, type Asset, type Dashboard, type Form } from '../shared/contracts'
import { Brand, api, time } from './contracts/api'
import { Team, Send, Detail } from './contracts/Manage'
import { Designer } from './contracts/Designer'
import './style.css'
import './contracts/style.css'

const nav = [
  ['문서함', FileStack],
  ['템플릿', PanelTop],
  ['공유 링크', Link2],
] as const
function Workspace() {
  const [data, set] = useState<Dashboard>(),
    [tab, go] = useState(0),
    [q, query] = useState(''),
    [filter, status] = useState('')
  const [editor, edit] = useState<{ form: Form; asset: Asset } | true>(),
    [send, start] = useState<Form>(),
    [info, show] = useState<Info>(),
    [team, members] = useState(false)
  const task = useTask()
  async function refresh(page = 0) {
    set(await api<Dashboard>('dashboard/' + page))
  }
  useEffect(() => {
    if (token()) task.run(() => refresh())
  }, [])
  if (!data)
    return (
      <main className="box center vlogin">
        <Brand />
        <h1>워크스페이스 열기</h1>
        <p>발급받은 사용자 키를 입력하세요.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            login(String(new FormData(e.currentTarget).get('key')))
            task.run(() => refresh())
          }}
        >
          <input type="password" name="key" aria-label="사용자 키" placeholder="사용자 키" required />
          <Alert text={task.error} />
          <button className="primary wide" disabled={task.busy}>
            <KeyRound />
            로그인
          </button>
        </form>
      </main>
    )
  const may = data.me.role !== 'viewer'
  const close = () => {
    start(undefined)
    show(undefined)
    members(false)
  }
  const props = { data, close, refresh: () => refresh(data.page) }
  const open = async (id: string) => {
    const d = await api<Info>('requests/' + id)
    start(undefined)
    show(d)
  }
  if (editor)
    return (
      <Designer
        initial={editor === true ? undefined : editor}
        close={() => edit(undefined)}
        done={async (f) => {
          await refresh()
          edit(undefined)
          go(1)
          start(f)
        }}
      />
    )
  const items = data.items.filter(
    (i) =>
      (!filter || filter === i.status) &&
      [i.title, ...i.people.map((p) => p.name)].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <div className="frame">
      <aside className="rail">
        <Brand />
        <div className="space">
          <span>{data.space.slice(0, 1)}</span>
          <div>
            <b>{data.space}</b>
            <small>
              {roles[data.me.role]} · {data.me.name}
            </small>
          </div>
        </div>
        <nav>
          {nav.map(([title, Icon], i) =>
            i === 2 && !may ? null : (
              <button
                key={i}
                className={tab === i ? 'current' : ''}
                onClick={() => {
                  go(i)
                  task.run(() => refresh())
                }}
              >
                <Icon />
                {title}
              </button>
            ),
          )}
          {data.me.role === 'owner' && (
            <button onClick={() => members(true)}>
              <Users />
              사용자
            </button>
          )}
        </nav>
        <div className="bottom">
          <button onClick={logout}>
            <LogOut />
            로그아웃
          </button>
        </div>
      </aside>
      <main className="work">
        <div className="row spread wrap">
          <div className="row">
            {data.demo && <span className="badge demo">연습 모드</span>}
            <span className="muted">{data.demo ? '가상 데이터 · 외부 발송 꺼짐' : data.space}</span>
          </div>
          <button className="quiet" onClick={() => task.run(() => refresh(data.page))}>
            <RefreshCw />
            새로고침
          </button>
        </div>
        <div className="row spread heading">
          <h1>{nav[tab][0]}</h1>
          {may && (
            <button className="primary big" onClick={() => edit(true)}>
              <Plus />
              PDF로 시작
            </button>
          )}
        </div>
        <Alert text={task.error} />
        {tab === 0 && (
          <>
            {may && (
              <section className="starter">
                <div>
                  <b>자주 쓰는 문서가 있나요?</b>
                  <p>저장된 입력란을 그대로 쓰고 참여자만 지정하세요.</p>
                  <button onClick={() => go(1)}>
                    템플릿에서 요청
                    <ArrowRight />
                  </button>
                </div>
                <div className="stack" aria-hidden>
                  <div />
                  <div />
                  <div>
                    <Files />
                    <i />
                    <i />
                    <i />
                    <PenTool />
                  </div>
                </div>
              </section>
            )}
            <section className="box contracts">
              <div className="row wrap tools">
                <label className="row search">
                  <Search size={19} />
                  <input
                    placeholder="현재 페이지 문서명, 참여자 검색"
                    value={q}
                    onChange={(e) => query(e.target.value)}
                  />
                </label>
                <select value={filter} aria-label="상태" onChange={(e) => status(e.target.value)}>
                  <option value="">전체 상태</option>
                  {Object.entries(states).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="record head">
                <span>문서 / 참여자</span>
                <span>서명 진행</span>
                <span>마감 일시</span>
                <span>상태</span>
              </div>
              {items.map((i) => (
                <button key={i.id} className="record" onClick={() => task.run(() => open(i.id))}>
                  <span>
                    {i.title}
                    <small>{i.people.map((p) => p.name).join(' · ')}</small>
                  </span>
                  <span>
                    {i.people.filter((p) => p.signed).length} / {i.people.length}명{' '}
                    <small>{i.mode === 'parallel' ? '동시' : '순차'}</small>
                  </span>
                  <span>{time(i.until)}</span>
                  <span className={'state ' + i.status}>{states[i.status]}</span>
                  <ChevronRight />
                </button>
              ))}
              {!items.length && <p className="empty">표시할 문서가 없습니다.</p>}
            </section>
            <div className="pager">
              <button disabled={!data.page} onClick={() => task.run(() => refresh(data.page - 1))}>
                이전
              </button>
              {data.page + 1}쪽
              <button disabled={!data.more} onClick={() => task.run(() => refresh(data.page + 1))}>
                다음
              </button>
            </div>
          </>
        )}
        {tab === 1 && (
          <div className="gallery">
            {!data.forms.length && <p>아직 템플릿이 없습니다.</p>}
            {data.forms.map((f) => (
              <div className="box card" key={f.id}>
                <PanelTop />
                <h2>{f.title}</h2>
                <p>
                  {f.count}명 · 입력란 {f.fields.length}개
                </p>
                <small>{time(f.created)} 생성</small>
                {may && (
                  <div className="row wrap actionsEnd">
                    <button
                      onClick={() =>
                        task.run(async () => edit({ asset: await api<Asset>('assets/' + f.asset), form: f }))
                      }
                    >
                      복제 편집
                    </button>
                    <button className="primary" onClick={() => start(f)}>
                      서명 요청
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {tab === 2 && (
          <>
            <p>
              1인용 템플릿의 서명 요청에서 공유 링크를 만들 수 있습니다. 마감 후에도 이미 만들어진 요청은 개별
              기한까지 유지됩니다.
            </p>
            {data.campaigns.map((c) => (
              <div key={c.id} className="box card">
                <b>{c.title}</b>
                <p>
                  {c.count} / {c.limit}건 · {time(c.until)}까지
                </p>
                {!c.closed && c.until > Date.now() && c.count < c.limit ? (
                  <div className="row wrap">
                    <Links url={c.url!} />
                    <button
                      onClick={() => {
                        if (confirm('공유 링크 접수를 마감할까요?'))
                          task.run(async () => {
                            await api('campaigns/' + c.id + '/close', {})
                            await refresh()
                          })
                      }}
                    >
                      접수 마감
                    </button>
                  </div>
                ) : (
                  <small>마감</small>
                )}
              </div>
            ))}
          </>
        )}
      </main>
      {team && <Team {...props} />}
      {info && <Detail initial={info} {...props} />}
      {send && (
        <Send
          form={send}
          open={open}
          {...props}
          refresh={async () => {
            await refresh()
            go(0)
            query('')
            status('')
          }}
        />
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  location.pathname === '/s' ? <Guest /> : location.pathname === '/join' ? <Join /> : <Workspace />,
)
