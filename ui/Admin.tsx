import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  FilePenLine,
  Files,
  LogOut,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react'
import { koreanTime, type SigningTemplate, type Summary } from '../shared/model'
import { Alert, api, DownloadPdf, Header, Links, logout, Modal, useTask } from './common'
import { Templates } from './Templates'

const labels = {
  pending: '서명 대기',
  completed: '서명 완료',
  declined: '거절',
  expired: '만료',
  cancelled: '취소',
}
const badge = (r: Summary) => <span className={'badge ' + r.status}>{labels[r.status]}</span>
const when = (s: string) =>
  koreanTime(s)
    .replace(/년 |월 /g, '. ')
    .replace('일', '')
    .slice(0, 18)
function Create({
  close,
  created,
  template,
  demo,
}: {
  close: () => void
  created: () => void
  template: SigningTemplate
  demo: boolean
}) {
  const [people, set] = useState([{ name: '', phone: '' }]),
    [issued, issuedSet] = useState<Summary[]>([])
  const task = useTask()
  return (
    <Modal title={issued.length ? '서명 링크 준비 완료' : '새 서명 요청'} close={close}>
      {issued.length ? (
        <>
          <p>각 링크는 해당 서명자에게만 전달하세요. 인증 문자는 서명자가 요청할 때 발송됩니다.</p>
          {issued.map((r) => (
            <div key={r.id} className="panel">
              <h3>{r.profile.name}</h3>
              <Links url={r.url} />
            </div>
          ))}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const { days, ...common } = Object.fromEntries(new FormData(e.currentTarget))
            task.run(async () => {
              issuedSet(
                await api<Summary[]>(
                  'admin/requests',
                  people.map((p) => ({ profile: { ...p, ...common }, days: Number(days) })),
                ),
              )
              created()
            })
          }}
        >
          <p>
            {template.title} · 서류 {template.sections.length}개 · 버전 {template.version}
          </p>
          {demo && <p className="notice">연습용입니다. 가상의 이름과 전화번호를 사용하세요.</p>}
          <h3>서명자</h3>
          {people.map((p, i) => (
            <div className="row person" key={i}>
              <input
                required
                placeholder="이름"
                aria-label={'이름 ' + (i + 1)}
                value={p.name}
                onChange={(e) => set(people.map((v, j) => (i === j ? { ...v, name: e.target.value } : v)))}
              />
              <input
                required
                type="tel"
                placeholder="010-0000-0000"
                aria-label={'연락처 ' + (i + 1)}
                value={p.phone}
                onChange={(e) => set(people.map((v, j) => (i === j ? { ...v, phone: e.target.value } : v)))}
              />
              {people.length > 1 && (
                <button type="button" onClick={() => set(people.filter((_, j) => j !== i))}>
                  삭제
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="quiet"
            disabled={people.length >= 100}
            onClick={() => set([...people, { name: '', phone: '' }])}
          >
            <Plus />
            서명자 추가
          </button>
          <div className="pair">
            <label>
              과정·행사명
              <input name="courseName" placeholder="교육 과정 또는 행사" />
            </label>
            <label>
              회차
              <input name="courseRound" placeholder="1" />
            </label>
            <label>
              시작일
              <input name="courseStart" type="date" />
            </label>
            <label>
              종료일
              <input name="courseEnd" type="date" />
            </label>
          </div>
          <label>
            링크 유효 기간 (일)
            <input type="number" name="days" defaultValue={7} min="1" max="90" required />
          </label>
          <Alert text={task.error} />
          <button className="primary wide" disabled={task.busy}>
            {people.length}명 서명 링크 만들기
          </button>
        </form>
      )}
    </Modal>
  )
}
function Details({
  item,
  close,
  update,
}: {
  item: Summary
  close: () => void
  update: (v: Summary) => void
}) {
  const task = useTask(),
    [op, set] = useState(''),
    [why, reason] = useState('')
  const path = 'admin/requests/' + item.id
  async function act(action: string) {
    const next = await api<Summary>(path + '/' + action, { reason: why })
    set('')
    reason('')
    update(next)
  }
  const done = item.status === 'completed'
  return (
    <Modal title="서명 요청 상세" close={close}>
      <div className="panel">
        <div className="row spread">
          <strong>
            {item.profile.name} · {item.profile.phone}
          </strong>
          {badge(item)}
        </div>
        <p>
          {item.title} · 버전 {item.version} · {item.revision}차
        </p>
        <p>
          {item.profile.courseName} {item.profile.courseRound && item.profile.courseRound + '회차'}
        </p>
        <p>기한 {koreanTime(item.expiresAt)}</p>
        <small>{item.id}</small>
        {item.previous && <small>이전 요청 {item.previous}</small>}
      </div>
      {item.status === 'pending' && <Links url={item.url} />}
      {done &&
        (item.pdf === 'ready' ? (
          <>
            <DownloadPdf id={item.id} admin />
            <details>
              <summary>PDF SHA-256</summary>
              <code>{item.pdfHash}</code>
            </details>
          </>
        ) : (
          <div>
            <p>서명은 완료됐습니다. PDF {item.pdf === 'building' ? '보관 중' : '보관 대기 또는 실패'}</p>
            <button disabled={task.busy} onClick={() => task.run(() => act('retry'))}>
              <RefreshCw />
              PDF 다시 보관
            </button>
          </div>
        ))}
      <h3>진행 이력</h3>
      <ol className="timeline">
        {item.history.map((e, i) => (
          <li key={i}>
            {e.label}
            <small>
              {koreanTime(e.at)} · {e.ip}
            </small>
          </li>
        ))}
      </ol>
      {!item.supersededBy && (
        <div className="row">
          {item.status === 'pending' && (
            <button className="danger" onClick={() => set('cancel')}>
              요청 취소
            </button>
          )}
          <button onClick={() => set('reissue')}>재발급</button>
        </div>
      )}
      {op && (
        <div className="panel">
          <label>
            {op === 'cancel' ? '취소' : '재발급'} 사유
            <input
              value={why}
              placeholder="두 글자 이상 입력하세요"
              onChange={(e) => reason(e.target.value)}
            />
          </label>
          <p>
            {op === 'cancel'
              ? '대기 중인 링크가 종료됩니다.'
              : '현재 서식으로 7일간 유효한 새 링크를 발급합니다. 완료된 서명본은 보존됩니다.'}
          </p>
          <button
            className="primary"
            disabled={task.busy || why.trim().length < 2}
            onClick={() => task.run(() => act(op))}
          >
            {op === 'cancel' ? '취소 확정' : '재발급 확정'}
          </button>
        </div>
      )}
      <Alert text={task.error} />
    </Modal>
  )
}
export function Admin({ demo }: { demo: boolean }) {
  const [tab, setTab] = useState('requests'),
    [page, setPage] = useState(0),
    [q, search] = useState('')
  const [data, set] = useState<{ items: Summary[]; more: boolean }>({ items: [], more: false })
  const [template, save] = useState<SigningTemplate>()
  const [modal, show] = useState<Summary | 'new' | null>(null)
  const task = useTask()
  function refresh(p = page) {
    task.run(async () => {
      const [rows, t] = await Promise.all([
        api<typeof data>('admin/requests?page=' + p),
        api<SigningTemplate>('admin/template'),
      ])
      set(rows)
      save(t)
      setPage(p)
    })
  }
  useEffect(() => {
    refresh()
  }, [])
  const items = data.items.filter((r) =>
    [r.profile.name, r.title, r.profile.courseName, labels[r.status]].join(' ').includes(q),
  )
  return (
    <>
      <Header demo={demo}>
        <button className={tab === 'requests' ? 'nav active' : 'nav'} onClick={() => setTab('requests')}>
          <Files />
          서명함
        </button>
        <button
          className={tab === 'template' ? 'nav active' : 'nav'}
          disabled={!template}
          onClick={() => setTab('template')}
        >
          <FilePenLine />
          서식 편집
        </button>
        <button className="icon" aria-label="로그아웃" onClick={logout}>
          <LogOut />
        </button>
      </Header>
      <main>
        <Alert text={task.error} />
        {tab === 'template' && template ? (
          <Templates current={template} onSave={save} />
        ) : (
          <>
            <div className="row spread title wrap">
              <div>
                <div className="meta">문서 관리</div>
                <h1>서명함</h1>
                <p>
                  {demo
                    ? '가상 서명자로 서류 확인부터 PDF 보관까지 체험하세요.'
                    : '요청별 진행 상황과 서명본을 확인하세요.'}
                </p>
              </div>
              <button className="primary big" disabled={!template} onClick={() => show('new')}>
                <Plus />새 서명 요청
              </button>
            </div>
            <div className="box list">
              <div className="row spread tools">
                <div className="row search">
                  <Search />
                  <input
                    placeholder="이 페이지에서 이름, 과정, 상태 검색"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </div>
                <button
                  className="icon"
                  disabled={task.busy}
                  aria-label="새로 고침"
                  onClick={() => refresh()}
                >
                  <RefreshCw />
                </button>
              </div>
              <div className="grid heading">
                <span>서명자</span>
                <span>문서 / 과정</span>
                <span>요청일</span>
                <span>진행 상태</span>
                <span />
              </div>
              {items.map((r) => (
                <button key={r.id} className="grid line" onClick={() => show(r)}>
                  <strong>{r.profile.name}</strong>
                  <span>
                    {r.title}
                    <small>
                      {r.profile.courseName || '개별 요청'} · {r.revision}차
                    </small>
                  </span>
                  <span>{when(r.createdAt)}</span>
                  {badge(r)}
                  <ChevronRight />
                </button>
              ))}
              {!items.length && (
                <div className="empty">
                  <Files />
                  <h3>
                    {task.busy ? '불러오는 중' : q ? '검색 결과가 없습니다' : '서명할 서류를 준비하세요'}
                  </h3>
                  {!q && !task.busy && <p>서식 편집에서 내용을 확인하고 첫 서명 요청을 만드세요.</p>}
                </div>
              )}
              <div className="row spread pager">
                <span>
                  {page + 1}페이지 · {items.length}건
                </span>
                <div className="row">
                  <button
                    disabled={!page || task.busy}
                    onClick={() => refresh(page - 1)}
                    aria-label="이전 페이지"
                  >
                    <ArrowLeft />
                  </button>
                  <button
                    disabled={!data.more || task.busy}
                    onClick={() => refresh(page + 1)}
                    aria-label="다음 페이지"
                  >
                    <ArrowRight />
                  </button>
                </div>
              </div>
            </div>
            {template && (
              <div className="row spread template-info wrap">
                <span>
                  <FilePenLine />
                  현재 서식　<strong>{template.title}</strong> · 문서 {template.sections.length}개 · 버전{' '}
                  {template.version}
                </span>
                <button className="quiet" onClick={() => setTab('template')}>
                  서식 살펴보기 <ArrowRight />
                </button>
              </div>
            )}
          </>
        )}
        {modal === 'new' && template ? (
          <Create template={template} demo={demo} close={() => show(null)} created={() => refresh(0)} />
        ) : modal && modal !== 'new' ? (
          <Details
            item={modal}
            close={() => show(null)}
            update={(v) => {
              show(v)
              refresh(0)
            }}
          />
        ) : null}
      </main>
    </>
  )
}
