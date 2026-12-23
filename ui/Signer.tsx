import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eraser,
  FileCheck2,
  LockKeyhole,
  PenLine,
  ShieldCheck,
} from 'lucide-react'
import { koreanTime, renderSections, signatureNames, type SignView } from '../shared/model'
import { createSignatureChoices } from './choices'
import { Alert, api, DownloadPdf, Header, Modal, useTask } from './common'

type Change = (action: string, fields?: object) => Promise<SignView>
function Draw({ change }: { change: (url: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = useRef<number | null>(null)
  function draw(e: PointerEvent<HTMLCanvasElement>, start: boolean) {
    const node = e.currentTarget
    if (start) {
      node.setPointerCapture(e.pointerId)
      active.current = e.pointerId
    }
    if (active.current !== e.pointerId) return
    const rect = node.getBoundingClientRect(),
      ctx = node.getContext('2d')!
    const x = ((e.clientX - rect.left) * node.width) / rect.width,
      y = ((e.clientY - rect.top) * node.height) / rect.height
    ctx.strokeStyle = '#1c3142'
    ctx.lineWidth = 5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (start) {
      ctx.beginPath()
      ctx.moveTo(x, y)
    } else {
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  }
  return (
    <div>
      <canvas
        width="960"
        height="340"
        ref={canvas}
        aria-label="직접 서명하기"
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e, false)}
        onPointerUp={(e) => {
          if (active.current === e.pointerId) {
            active.current = null
            change(e.currentTarget.toDataURL())
          }
        }}
      />
      <button
        className="quiet"
        onClick={() => {
          canvas.current!.getContext('2d')!.clearRect(0, 0, 960, 340)
          change('')
        }}
      >
        <Eraser />
        지우기
      </button>
    </div>
  )
}
function SignBox({ view, act, close }: { view: SignView; act: Change; close: () => void }) {
  const [choices, set] = useState<string[]>([]),
    [style, select] = useState(-1),
    [ink, setInk] = useState('')
  const [agreed, agree] = useState(false),
    [showDrawing, draw] = useState(false)
  const [code, input] = useState(''),
    [time, tick] = useState(Date.now())
  const [preview, show] = useState(false)
  const task = useTask()
  const image = showDrawing ? ink : choices[style]
  function changeMode(next: boolean) {
    draw(next)
    agree(false)
    select(-1)
    setInk('')
  }
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (view.verified)
      createSignatureChoices(view.profile.name)
        .then(set)
        .catch(() => draw(true))
  }, [view.verified, view.profile.name])
  const remaining = Math.max(0, Math.ceil(((view.challengeUntil || 0) - time) / 1000))
  return (
    <Modal
      title={view.verified ? '서명 선택' : '휴대전화 확인'}
      close={() => {
        if (!task.busy) close()
      }}
    >
      {!view.verified ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            task.run(() => act('verify', { code }))
          }}
        >
          <p>
            {view.demo
              ? '연습 모드에서는 문자를 발송하지 않습니다. 화면에 표시된 번호를 입력하세요.'
              : view.profile.phone.replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2') +
                ' 번호로 인증 문자를 보냅니다.'}
          </p>
          <button
            className="wide"
            type="button"
            disabled={task.busy || remaining > 0}
            onClick={() => task.run(() => act('send'))}
          >
            {remaining ? '재요청까지 ' + remaining + '초' : '인증번호 받기'}
          </button>
          {view.demoCode && (
            <p className="notice">
              연습용 번호 <b data-testid="code">{view.demoCode}</b>
            </p>
          )}
          <label>
            인증번호
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="숫자 6자리"
              value={code}
              onChange={(e) => input(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <button className="wide primary" disabled={task.busy || code.length !== 6}>
            인증하기 <ArrowRight />
          </button>
        </form>
      ) : (
        <>
          <p>
            서명자 {view.profile.name} · 문서 {view.template.sections.length}개
          </p>
          <div className="row mode">
            <button className={!showDrawing ? 'selected' : ''} onClick={() => changeMode(false)}>
              이름 서명·도장
            </button>
            <button className={showDrawing ? 'selected' : ''} onClick={() => changeMode(true)}>
              <PenLine />
              직접 쓰기
            </button>
          </div>
          {showDrawing ? (
            <Draw
              change={(url) => {
                setInk(url)
                agree(false)
              }}
            />
          ) : (
            <div className="stamps">
              {choices.length ? (
                choices.map((url, i) => (
                  <button
                    aria-label={signatureNames[i]}
                    aria-pressed={style === i}
                    key={i}
                    className={style === i ? 'selected' : ''}
                    onClick={() => {
                      select(i)
                      agree(false)
                    }}
                  >
                    <img alt={signatureNames[i]} src={url} />
                  </button>
                ))
              ) : (
                <p>서명을 만들고 있습니다…</p>
              )}
            </div>
          )}
          {image && (
            <button className="quiet" onClick={() => show(!preview)}>
              {preview ? '미리보기 접기' : '서명 적용 미리보기'}
            </button>
          )}
          {preview && image && (
            <div
              className="preview"
              dangerouslySetInnerHTML={{
                __html: renderSections(view.template, view.profile, view.day, image),
              }}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              disabled={!image || task.busy}
              checked={agreed}
              onChange={(e) => agree(e.target.checked)}
            />
            확인한 모든 서류에 이 서명을 적용하는 데 동의합니다.
          </label>
          <button
            className="wide primary"
            disabled={!image || !agreed || task.busy}
            onClick={() => task.run(() => act('sign', { style: showDrawing ? 8 : style, image, agreed }))}
          >
            <Check />
            {task.busy ? '서명본을 만들고 있습니다…' : '서명 완료'}
          </button>
        </>
      )}
      <Alert text={task.error} />
    </Modal>
  )
}
export function Signer() {
  const [view, set] = useState<SignView>(),
    [active, select] = useState(''),
    [open, show] = useState(false),
    [declined, decline] = useState(false)
  const task = useTask()
  const refresh = async () => {
    set(await api<SignView>('sign'))
  }
  useEffect(() => {
    task.run(refresh)
  }, [])
  async function act(action: string, fields?: object) {
    const next = await api<SignView>('sign', { action, documentHash: view?.documentHash, ...fields })
    if (next.status === 'declined') decline(true)
    else
      set((prev) => ({ ...next, demoCode: next.demoCode ?? (!next.verified ? prev?.demoCode : undefined) }))
    return next
  }
  if (declined)
    return (
      <main className="center box">
        <h1>요청을 거절했습니다</h1>
        <p>서명이 기록되지 않았습니다.</p>
      </main>
    )
  if (!view)
    return (
      <main className="center box">
        <h2>{task.error || '문서를 열고 있습니다…'}</h2>
      </main>
    )
  const sections = view.template.sections
  const section = sections.find((s) => s.id === active)
  const all = view.confirmed.length === sections.length
  const ready = all && (!view.notice || view.storageApproved)
  const completed = view.status === 'completed'
  const done = section && view.confirmed.includes(section.id)
  const choose = (id: string) =>
    task.run(async () => {
      await act('view', { section: id })
      select(id)
      window.scrollTo(0, 0)
    })
  return (
    <>
      <Header demo={view.demo}>
        <span className="meta">{view.profile.name} 님</span>
      </Header>
      {completed ? (
        <main className="center box">
          <CheckCircle2 className="success" />
          <h1>서명 완료</h1>
          <p>
            {view.template.title} · {koreanTime(view.signedAt!)}
          </p>
          {view.pdf === 'ready' ? (
            view.verified ? (
              <>
                <DownloadPdf id={view.id} />
                <p>인증 후 30분 안에 이 브라우저에서 저장하세요.</p>
              </>
            ) : (
              <p>PDF가 필요하면 발급 담당자에게 문의하세요.</p>
            )
          ) : (
            <>
              <p>
                {view.pdf === 'failed'
                  ? '서명이 기록됐지만 PDF를 보관하지 못했습니다. 담당자에게 보관 재시도를 요청하세요.'
                  : '서명본 보관 중입니다.'}
              </p>
              <button onClick={() => task.run(refresh)}>상태 확인</button>
            </>
          )}
          {view.pdfHash && (
            <details>
              <summary>PDF SHA-256</summary>
              <code>{view.pdfHash}</code>
            </details>
          )}
          <Alert text={task.error} />
        </main>
      ) : (
        <main>
          <div className="title row spread wrap">
            <div>
              <div className="meta">전자서명 요청 · {view.revision}차</div>
              <h1>{view.template.title}</h1>
              <p>
                {view.profile.courseName} {view.profile.courseRound && view.profile.courseRound + '회차'}
              </p>
            </div>
            <div className="progress">
              <span>
                {view.confirmed.length} / {sections.length}개 확인
              </span>
              <progress max={sections.length} value={view.confirmed.length} />
            </div>
          </div>
          <Alert text={task.error} />
          <div className="columns">
            <aside className="box side">
              <div className="meta">서류 목록</div>
              {sections.map((s, i) => (
                <button
                  key={s.id}
                  disabled={task.busy}
                  className={'item ' + (s.id === active ? 'selected' : '')}
                  onClick={() => choose(s.id)}
                >
                  <span className="step">{view.confirmed.includes(s.id) ? <Check /> : i + 1}</span>
                  {s.title}
                </button>
              ))}
              <p className="muted">
                기한 <br />
                {koreanTime(view.expiresAt)}
              </p>
              <button
                className="quiet danger"
                disabled={task.busy}
                onClick={() => {
                  if (confirm('서명 요청을 거절하면 이 링크가 종료됩니다. 거절할까요?'))
                    task.run(() => act('decline'))
                }}
              >
                요청 거절
              </button>
            </aside>
            <div className="box paper">
              {section ? (
                <>
                  <div
                    dangerouslySetInnerHTML={{
                      __html: renderSections(
                        { ...view.template, sections: [section] },
                        view.profile,
                        view.day,
                      ),
                    }}
                  />
                  {!done && (
                    <button
                      className="primary wide"
                      disabled={task.busy}
                      onClick={() =>
                        task.run(async () => {
                          const result = await act('confirm', { section: section.id })
                          select('')
                          if (
                            result.confirmed.length === sections.length &&
                            (!result.notice || result.storageApproved)
                          )
                            show(true)
                        })
                      }
                    >
                      <Check />
                      {section.kind === 'consent' ? '내용에 동의합니다' : '내용을 확인했습니다'}
                    </button>
                  )}
                  {done && (
                    <button className="wide" onClick={() => select('')}>
                      확인 완료 · 목록으로
                    </button>
                  )}
                </>
              ) : (
                <div className="intro">
                  <i>
                    <FileCheck2 />
                  </i>
                  <h2>{all ? '서류를 모두 확인했습니다' : '서류를 한 장씩 확인해주세요'}</h2>
                  <p>전체 서류를 확인한 후 문자 인증과 서명을 한 번만 진행합니다.</p>
                  {!all && (
                    <button
                      className="primary"
                      disabled={task.busy}
                      onClick={() => choose(sections.find((s) => !view.confirmed.includes(s.id))!.id)}
                    >
                      다음 서류 열기 <ArrowRight />
                    </button>
                  )}
                  {all && view.notice && !view.storageApproved && (
                    <div className="panel">
                      <p>{view.notice}</p>
                      <button
                        className="primary"
                        onClick={() =>
                          task.run(async () => {
                            await act('storage', { agreed: true })
                            show(true)
                          })
                        }
                      >
                        보관에 동의하고 계속
                      </button>
                    </div>
                  )}
                  {ready && (
                    <button className="primary" onClick={() => show(true)}>
                      <ShieldCheck />
                      인증·서명 계속하기
                    </button>
                  )}
                </div>
              )}
              <div className="foot">
                <LockKeyhole />
                서식 버전 {view.template.version} · {view.id.slice(0, 8)}
              </div>
            </div>
          </div>
          {open && <SignBox view={view} act={act} close={() => show(false)} />}
        </main>
      )}
    </>
  )
}
