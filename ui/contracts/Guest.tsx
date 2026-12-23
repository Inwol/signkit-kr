import { useEffect, useState } from 'react'
import { BadgeCheck, ChevronRight, CheckCircle2, RefreshCw } from 'lucide-react'
import { Alert, Modal, useTask } from '../common'
import { createSignatureChoices } from '../choices'
import { Draw } from '../Draw'
import { dateKst } from '../../shared/model'
import { position, textSize, types, type Field, type Values, type View } from '../../shared/contracts'
import { api, Brand, Download, time, uid } from './api'
export function Join() {
  const [info, set] = useState<{ title: string; available: boolean; until: number }>(),
    [name, input] = useState('')
  const task = useTask(),
    [key] = useState(uid)
  useEffect(() => {
    task.run(async () => set(await api('join')))
  }, [])
  return (
    <main className="center box">
      <Brand />
      <h1>{info?.title}</h1>
      {info &&
        (info.available ? (
          <>
            <p>이름을 입력하면 본인만 사용할 서명 문서가 하나 만들어집니다. 개인 링크는 공유하지 마세요.</p>
            <label>
              이름
              <input value={name} maxLength={40} onChange={(e) => input(e.target.value)} />
            </label>
            <button
              className="primary wide"
              disabled={!name.trim() || task.busy}
              onClick={() =>
                task.run(async () => {
                  const r = await api<{ url: string }>('join', { name, key })
                  location.replace(r.url)
                })
              }
            >
              내 문서 열기
              <ChevronRight />
            </button>
            <small>마감 {time(info.until)}</small>
          </>
        ) : (
          <p>접수가 마감되었습니다.</p>
        ))}
      <Alert text={task.error} />
    </main>
  )
}
function Ink({
  name,
  stamp,
  apply,
  close,
}: {
  name: string
  stamp: boolean
  apply: (s: string) => void
  close: () => void
}) {
  const [choices, set] = useState<string[]>([]),
    [ink, select] = useState('')
  const task = useTask()
  useEffect(() => {
    task.run(async () => set((await createSignatureChoices(name)).slice(stamp ? 4 : 0, stamp ? 8 : 4)))
  }, [])
  return (
    <Modal title={stamp ? '도장 선택' : '서명 선택'} close={close}>
      <div className="twocol inks">
        {choices.map((c, i) => (
          <button
            key={i}
            aria-label={(stamp ? '도장' : '서명') + ' ' + (i + 1)}
            className={ink === c ? 'selected' : ''}
            onClick={() => select(c)}
          >
            <img alt="" src={c} />
          </button>
        ))}
      </div>
      {!stamp && (
        <>
          <h3>직접 쓰기</h3>
          <Draw change={select} />
        </>
      )}
      <Alert text={task.error} />
      <button className="primary wide" disabled={!ink} onClick={() => apply(ink)}>
        입력란에 적용
      </button>
    </Modal>
  )
}
export function Guest() {
  const [v, set] = useState<View>(),
    [answers, fill] = useState<Values>({}),
    [picked, choose] = useState<Field>()
  const [agree, consent] = useState(false),
    [code, input] = useState(''),
    [sent, show] = useState(''),
    [declined, done] = useState(false)
  const [zoom, enlarge] = useState(false)
  const task = useTask()
  const refresh = async () => set(await api<View>('sign'))
  useEffect(() => {
    task.run(refresh)
  }, [])
  function update(f: Field, val: string) {
    fill((a) => ({ ...a, [f.id]: val }))
    consent(false)
  }
  if (declined)
    return (
      <main className="box center">
        <Brand />
        <h2>서명 요청을 거절했습니다.</h2>
      </main>
    )
  if (!v)
    return (
      <main className="box center">
        <Brand />
        <Alert text={task.error || '링크를 확인하고 있습니다.'} />
      </main>
    )
  const digest = v.digest,
    complete = v.fields.every((f) => answers[f.id]?.trim())
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          {v.demo && <span className="badge demo">연습 모드</span>}
          <b className="actions">{v.name} 님</b>
        </div>
      </header>
      <main className="guest">
        <div className="meta">
          {v.total}명 중 {v.completed}명 서명 · {time(v.until)}까지
        </div>
        <h1>{v.title}</h1>
        {v.locked ? (
          <div className="box card">
            <h2>문자 인증</h2>
            <p>요청자가 등록한 휴대전화에서 확인한 번호를 입력하세요.</p>
            <button
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  const r = await api<{ demoCode?: string }>('sign', { action: 'code', digest })
                  show(r.demoCode ? '연습용 번호 ' + r.demoCode : '5분 안에 입력하세요.')
                })
              }
            >
              인증번호 받기
            </button>
            <p>{sent}</p>
            <div className="row">
              <input
                aria-label="인증번호"
                inputMode="numeric"
                value={code}
                maxLength={6}
                placeholder="6자리"
                onChange={(e) => input(e.target.value)}
              />
              <button
                disabled={task.busy}
                className="primary"
                onClick={() =>
                  task.run(async () => set(await api('sign', { action: 'verify', code, digest })))
                }
              >
                확인
              </button>
            </div>
            <Alert text={task.error} />
          </div>
        ) : v.signed ? (
          <div className="box card">
            <CheckCircle2 className="good" />
            <h2>내 서명을 마쳤습니다</h2>
            <p>
              {v.pdfHash
                ? '모든 참여자가 서명했습니다. 기한이 지나기 전에 완료본을 저장하세요.'
                : v.status === 'completed'
                  ? '완료본을 준비 중입니다. 계속 지연되면 요청자에게 문의하세요.'
                  : '다른 참여자가 서명을 마치면 이 링크에서 완료본을 받을 수 있습니다.'}
            </p>
            {v.pdfHash ? (
              <>
                <Download route="sign/pdf" name={'contract-' + v.id} expected={v.pdfHash} />
                <small>완료본 SHA-256</small>
                <code>{v.pdfHash}</code>
              </>
            ) : (
              <button onClick={() => task.run(refresh)}>
                <RefreshCw />
                상태 새로고침
              </button>
            )}
            <Alert text={task.error} />
          </div>
        ) : (
          <>
            <div className="row spread">
              <p>문서를 검토하고 본인에게 배정된 항목을 채워주세요.</p>
              <button onClick={() => enlarge(!zoom)}>{zoom ? '원래 크기' : '확대'}</button>
            </div>
            {v.pages.map((p, i) => (
              <article key={i} className="review">
                <small>
                  {i + 1} / {v.pages.length}쪽
                </small>
                <div className="scrollpaper">
                  <div className="sheet" style={{ width: zoom ? '180%' : '100%' }}>
                    <img src={p.image} alt={i + 1 + '쪽'} />
                    {v.fields
                      .filter((f) => f.page === i)
                      .map((f) => {
                        const value = answers[f.id]
                        return (
                          <button
                            type="button"
                            aria-label={f.label + ' 위치'}
                            key={f.id}
                            className={'field answer ' + (value ? 'inked' : '')}
                            style={{ ...position(f), fontSize: textSize(f, p, value || '') * 100 + 'cqw' }}
                            onClick={() => document.getElementById(f.id)?.focus()}
                          >
                            {!value ? (
                              f.label
                            ) : f.type === 'stamp' || f.type === 'signature' ? (
                              <img src={value} alt="" />
                            ) : f.type === 'check' ? (
                              <svg viewBox="0 0 32 32" style={{ width: '100%', height: '100%' }}>
                                <path d="M5 17 L13 25 L28 7" fill="none" stroke="#17373f" strokeWidth="4" />
                              </svg>
                            ) : (
                              value
                            )}
                          </button>
                        )
                      })}
                  </div>
                </div>
                {v.fields.some((f) => f.page === i) && (
                  <div className="card box rows">
                    {v.fields
                      .filter((f) => f.page === i)
                      .map((f) => (
                        <div key={f.id} className="entry">
                          <label htmlFor={f.id}>
                            {f.label}
                            <small>{types[f.type]} · 필수</small>
                          </label>
                          {f.type === 'signature' || f.type === 'stamp' ? (
                            <button
                              id={f.id}
                              aria-label={types[f.type] + (answers[f.id] ? ' 변경' : ' 입력')}
                              onClick={() => choose(f)}
                            >
                              {answers[f.id] && <img src={answers[f.id]} alt="" />}
                              {types[f.type]} {answers[f.id] ? '변경' : '입력'}
                            </button>
                          ) : f.type === 'check' ? (
                            <input
                              id={f.id}
                              type="checkbox"
                              checked={!!answers[f.id]}
                              onChange={(e) => update(f, e.target.checked ? 'yes' : '')}
                            />
                          ) : (
                            <input
                              id={f.id}
                              type={f.type === 'date' ? 'date' : 'text'}
                              maxLength={60}
                              placeholder={f.type === 'date' ? dateKst() : f.label}
                              value={answers[f.id] || ''}
                              onChange={(e) => update(f, e.target.value)}
                            />
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </article>
            ))}
            <details>
              <summary>문서 식별 정보</summary>
              <small>원본 SHA-256</small>
              <code>{v.sourceHash}</code>
              <small>요청 SHA-256</small>
              <code>{digest}</code>
            </details>
            <div className="box card">
              <h2>최종 확인</h2>
              <p>
                {v.otp
                  ? '인증번호 확인을 거쳤습니다.'
                  : '이 요청은 개인 링크를 사용합니다. 별도 신원 확인 절차가 없습니다.'}
              </p>
              {v.notice && <p>{v.notice}</p>}
              <label className="row">
                <input
                  type="checkbox"
                  checked={agree}
                  disabled={!complete}
                  onChange={(e) => consent(e.target.checked)}
                />
                문서와 입력 내용을 확인했고{v.notice ? ' 보관 안내 및' : ''} 전자서명에 동의합니다.
              </label>
              <Alert text={task.error} />
              <div className="row actionsEnd">
                <button
                  className="quiet danger"
                  disabled={task.busy}
                  onClick={() => {
                    const reason = prompt('거절 사유를 입력하세요. 요청자가 확인할 수 있습니다.')
                    if (reason)
                      task.run(async () => {
                        await api('sign', { action: 'decline', digest, reason })
                        done(true)
                      })
                  }}
                >
                  거절
                </button>
                <button
                  className="primary grow"
                  disabled={!agree || !complete || task.busy}
                  onClick={() =>
                    task.run(async () => {
                      set(await api<View>('sign', { action: 'sign', agree, values: answers, digest }))
                      window.scrollTo(0, 0)
                    })
                  }
                >
                  <BadgeCheck />
                  {task.busy ? '처리 중…' : '서명 완료'}
                </button>
              </div>
            </div>
            {picked && (
              <Ink
                name={v.name}
                stamp={picked.type === 'stamp'}
                close={() => choose(undefined)}
                apply={(s) => {
                  update(picked, s)
                  choose(undefined)
                }}
              />
            )}
          </>
        )}
      </main>
    </>
  )
}
