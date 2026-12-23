import { useState } from 'react'
import { ArrowRight, Check, ShieldCheck, RefreshCw } from 'lucide-react'
import { Alert, Links, Modal, useTask } from '../common'
import {
  roles,
  states,
  type Dashboard,
  type Member,
  type Info,
  type Form,
  type Item,
  type Party,
} from '../../shared/contracts'
import { api, Download, time, uid, saveFile } from './api'
type Props = { data: Dashboard; close: () => void; refresh: () => Promise<void> }

export function Team({ data, close, refresh }: Props) {
  const [grant, set] = useState(''),
    [space, create] = useState(false),
    task = useTask()
  return (
    <Modal title="사용자와 워크스페이스" close={close}>
      {grant ? (
        <>
          <h3>접근 키를 안전하게 전달하세요</h3>
          <p>이 창을 닫으면 다시 표시되지 않습니다. 새 공간은 별도 창에서 해당 키로 로그인하세요.</p>
          <input aria-label="발급 키" value={grant} readOnly onFocus={(e) => e.target.select()} />
          <button className="primary wide" onClick={close}>
            확인
          </button>
        </>
      ) : (
        <>
          <p>소유자는 사용자 관리, 작성자는 계약 작성과 관리, 열람자는 문서와 완료본 조회가 가능합니다.</p>
          {data.members.map((m) => (
            <div className="person" key={m.id}>
              <div>
                <b>
                  {m.name} · {roles[m.role]}
                </b>
                <small>{m.disabled ? '해지' : m.until ? time(m.until) + '까지' : '기본 계정'}</small>
              </div>
              {m.id !== data.me.id && !m.disabled && (
                <button
                  className="danger"
                  disabled={task.busy}
                  onClick={() => {
                    if (confirm('사용자 키를 해지할까요?'))
                      task.run(async () => {
                        await api('members/' + m.id + '/revoke', {})
                        await refresh()
                      })
                  }}
                >
                  해지
                </button>
              )}
            </div>
          ))}
          {data.root && (
            <div className="row wrap actionsEnd">
              <button onClick={() => create(false)} className={!space ? 'selected' : ''}>
                사용자 추가
              </button>
              <button onClick={() => create(true)} className={space ? 'selected' : ''}>
                새 워크스페이스
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              task.run(async () => {
                const r = await api<{ key: string; member: Member }>(
                  space ? 'spaces' : 'members',
                  space
                    ? { space: fd.get('space'), name: fd.get('name') }
                    : { name: fd.get('name'), role: fd.get('role'), days: Number(fd.get('days')) },
                )
                set(r.key)
                await refresh()
              })
            }}
          >
            {space && (
              <label>
                공간 이름
                <input name="space" maxLength={40} required />
              </label>
            )}
            <label>
              {space ? '새 공간 소유자' : '사용자 이름'}
              <input name="name" maxLength={40} required />
            </label>
            {space ? (
              <p>별도 공간의 첫 소유자 키는 365일간 유효합니다.</p>
            ) : (
              <div className="twocol">
                <label>
                  역할
                  <select name="role" defaultValue="viewer">
                    {Object.entries(roles).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  유효 일수
                  <input name="days" type="number" min={1} max={365} defaultValue={90} />
                </label>
              </div>
            )}
            <button className="primary wide" disabled={task.busy}>
              접근 키 발급
            </button>
          </form>
        </>
      )}
      <Alert text={task.error} />
    </Modal>
  )
}
export function Send({
  data,
  form,
  close,
  refresh,
  open,
}: { form: Form; open: (id: string) => Promise<void> } & Props) {
  const [people, set] = useState<Party[]>(Array.from({ length: form.count }, () => ({ name: '' })))
  const [title, name] = useState(form.title),
    [days, expire] = useState(7),
    [mode, choose] = useState('sequential')
  const [method, select] = useState('people'),
    [bulk, write] = useState(''),
    [limit, max] = useState(50)
  const task = useTask(),
    [key] = useState(uid)
  function edit(i: number, p: Partial<Party>) {
    set((prev) => prev.map((old, n) => (i === n ? { ...old, ...p } : old)))
  }
  async function send() {
    if (method === 'public') {
      await api('campaigns', { form: form.id, key, days, limit })
      await refresh()
      close()
      return
    }
    const groups =
      method === 'bulk'
        ? bulk
            .trim()
            .split(/\r?\n/)
            .map((line) => {
              const parts = line.split(/[,\t]/).map((v) => v.trim())
              if (parts.length > 2 || !parts[0]) throw Error('한 줄에 이름과 선택 사항인 번호만 입력하세요.')
              return [{ name: parts[0], phone: parts[1] || undefined }]
            })
        : [people]
    const docs = await api<Item[]>('requests', { key, form: form.id, days, mode, groups, title })
    await refresh()
    if (docs.length === 1) await open(docs[0].id)
    else close()
  }
  return (
    <Modal title="서명 요청 준비" close={close}>
      <p>
        {form.title} · 참여자 {form.count}명 · 입력란 {form.fields.length}개
      </p>
      {form.count === 1 && (
        <div className="row wrap">
          {[
            ['people', '개인 요청'],
            ['bulk', '대량 요청'],
            ['public', '공유 링크'],
          ].map(([k, v]) => (
            <button key={k} className={method === k ? 'selected' : ''} onClick={() => select(k)}>
              {v}
            </button>
          ))}
        </div>
      )}
      {method !== 'public' && (
        <label>
          문서 제목
          <input value={title} onChange={(e) => name(e.target.value)} maxLength={100} />
        </label>
      )}
      {form.count > 1 && (
        <div className="twocol actionsEnd">
          <button className={mode === 'sequential' ? 'selected' : ''} onClick={() => choose('sequential')}>
            순서대로
          </button>
          <button className={mode === 'parallel' ? 'selected' : ''} onClick={() => choose('parallel')}>
            동시에
          </button>
        </div>
      )}
      {method === 'bulk' ? (
        <label>
          한 줄에 한 명 · 최대 100명
          <textarea
            rows={6}
            value={bulk}
            onChange={(e) => write(e.target.value)}
            placeholder={'한예시\n윤가상'}
          />
        </label>
      ) : method === 'people' ? (
        people.map((p, i) => (
          <div className="twocol" key={i}>
            <label>
              {i + 1}번 이름
              <input value={p.name} maxLength={40} onChange={(e) => edit(i, { name: e.target.value })} />
            </label>
            {data.sms && (
              <label>
                문자 인증 번호{' '}
                <input
                  type="tel"
                  aria-label={i + 1 + '번 휴대전화'}
                  value={p.phone || ''}
                  placeholder="선택 · 숫자만"
                  onChange={(e) => edit(i, { phone: e.target.value || undefined })}
                />
              </label>
            )}
          </div>
        ))
      ) : (
        <label>
          참여 상한
          <input
            type="number"
            min={1}
            max={500}
            value={limit}
            onChange={(e) => max(Number(e.target.value))}
          />
        </label>
      )}
      <label>
        기한 (일)
        <input type="number" min={1} max={90} value={days} onChange={(e) => expire(Number(e.target.value))} />
      </label>
      <p>
        {method === 'public'
          ? '링크로 누구든 이름을 입력해 별도 계약을 만들 수 있습니다. 공개해도 되는 양식만 사용하세요. 만든 링크는 공유 링크 탭에 표시됩니다.'
          : (method === 'bulk' ? '각 행에 이름 또는 이름,휴대전화 형식으로 작성하세요. ' : '') +
            '휴대전화 번호가 없으면 링크만으로 서명합니다. 발급된 개인 링크를 각 참여자에게 전달하세요.'}
      </p>
      <Alert text={task.error} />
      <button className="primary wide" disabled={task.busy} onClick={() => task.run(send)}>
        {method === 'public' ? '공유 링크 만들기' : '요청 만들기'}
        <ArrowRight />
      </button>
    </Modal>
  )
}
export function Detail({ data, initial, close, refresh }: Props & { initial: Info }) {
  const [d, set] = useState(initial),
    [verified, check] = useState(false),
    task = useTask()
  const path = 'requests/' + d.id,
    may = data.me.role !== 'viewer'
  const act = (b?: object) =>
    task.run(async () => {
      set(await api<Info>(path, b))
      await refresh()
    })
  const form = data.forms.find((f) => f.id === d.form)
  return (
    <Modal title="요청 상세" close={close}>
      <div className="row spread">
        <h2>{d.title}</h2>
        <button className="icon" aria-label="새로고침" onClick={() => act()}>
          <RefreshCw />
        </button>
      </div>
      <p>
        {states[d.status]} · {d.mode === 'parallel' ? '동시' : '순차'} · {time(d.until)}까지
      </p>
      {d.people.map((p, i) => (
        <div className="signrow" key={i}>
          <div className="person">
            <b>
              {i + 1} · {p.name}
            </b>
            <small>
              {p.signed
                ? '서명 완료'
                : d.status !== 'pending'
                  ? '종료'
                  : p.opened
                    ? '열람'
                    : p.active
                      ? '서명 차례'
                      : '앞 서명 대기'}
              {p.phone ? ' · 문자 인증' : ''}
            </small>
          </div>
          {p.url && (
            <div className="row wrap">
              <Links url={p.url} />
              <button
                className="quiet"
                disabled={task.busy}
                onClick={() => {
                  if (confirm('이전 링크를 폐기하고 새 링크를 발급할까요?'))
                    act({ action: 'resend', person: i, key: uid() })
                }}
              >
                재발송
              </button>
            </div>
          )}
        </div>
      ))}
      {d.status === 'pending' && may && (
        <button
          className="danger quiet"
          disabled={task.busy}
          onClick={() => {
            const reason = prompt('모든 참여자의 요청을 취소하는 사유')
            if (reason) act({ action: 'cancel', reason })
          }}
        >
          요청 취소
        </button>
      )}
      {d.status === 'completed' && !d.pdfHash && (
        <div>
          <p>{d.archive === 'failed' ? '보관 실패' : '완료본을 만들고 있습니다.'}</p>
          {may && <button onClick={() => act({ action: 'retry' })}>PDF 다시 보관</button>}
        </div>
      )}
      {d.pdfHash && (
        <div className="report">
          <Download route={path + '/pdf'} name={'contract-' + d.id} expected={d.pdfHash} />
          <button
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                check(false)
                await api(path + '/verify')
                check(true)
              })
            }
          >
            <ShieldCheck />
            원본·기록·완료본 검증
          </button>
          {verified && (
            <span className="good">
              <Check />
              해시 검증 통과
            </span>
          )}
        </div>
      )}
      <Alert text={task.error} />
      <h3>감사 기록</h3>
      {[...d.trail].reverse().map((e) => (
        <div key={e.hash} className="audit">
          <b>{e.event}</b>
          <div>
            {e.by.split(' · ')[0]} <small>{time(e.time)}</small>
            {['거절', '취소'].includes(e.event) && <p>{e.detail}</p>}
          </div>
        </div>
      ))}
      <details>
        <summary>문서 해시와 원본</summary>
        <small>계약 번호</small>
        <code>{d.id}</code>
        <small>원본 SHA-256</small>
        <code>{d.sourceHash}</code>
        <small>요청 SHA-256</small>
        <code>{d.digest}</code>
        {d.pdfHash && (
          <>
            <small>완료본 SHA-256</small>
            <code>{d.pdfHash}</code>
          </>
        )}
        {form && (
          <Download
            route={'assets/' + form.asset + '/original'}
            name={'source-' + d.id}
            expected={d.sourceHash}
            original
          />
        )}
      </details>
      <button
        className="wide"
        onClick={() => {
          const audit = { ...d, people: d.people.map(({ url, ...p }) => p) }
          saveFile(
            new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' }),
            'audit-' + d.id + '.json',
          )
        }}
      >
        기록 JSON 저장
      </button>
    </Modal>
  )
}
