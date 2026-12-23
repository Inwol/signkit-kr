import { useState, useRef, type PointerEvent } from 'react'
import {
  ArrowLeft,
  CheckSquare,
  FileUp,
  CalendarDays,
  Type,
  PenLine,
  Stamp,
  Trash2,
  Move,
} from 'lucide-react'
import { Alert, useTask } from '../common'
import { api, uid, checksum } from './api'
import {
  dimensions,
  types,
  overlaps,
  position,
  type Asset,
  type Field,
  type Form,
} from '../../shared/contracts'
const icons = { signature: PenLine, stamp: Stamp, text: Type, date: CalendarDays, check: CheckSquare }
type Tool = keyof typeof types
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v))
export function Designer({
  initial,
  close,
  done,
}: {
  initial?: { form: Form; asset: Asset }
  close: () => void
  done: (f: Form) => Promise<void>
}) {
  const [asset, set] = useState(initial?.asset),
    [fields, update] = useState<Field[]>(initial?.form.fields || []),
    [title, name] = useState(initial?.form.title || '')
  const [count, number] = useState(initial?.form.count || 1),
    [person, who] = useState(0),
    [tool, choose] = useState<Tool>('signature')
  const [active, select] = useState(''),
    [error, warn] = useState('')
  const task = useTask(),
    drag = useRef<{ f: Field; left: number; top: number } | null>(null)
  const selected = fields.find((f) => f.id === active)
  const conflict = fields.some((a, i) => fields.slice(i + 1).some((b) => overlaps(a, b)))
  async function upload(file?: File) {
    if (file && file.size > 5242880) throw Error('PDF는 5 MiB 이하여야 합니다.')
    const data = await api<Asset>(file ? 'assets' : 'sample', file || {})
    if (file && (await checksum(file)) !== data.sha256) throw Error('업로드 해시가 일치하지 않습니다.')
    set(data)
    name(file ? file.name.replace(/\.pdf$/i, '') : '작업물 인수 확인서')
  }
  function change(id: string, patch: Partial<Field>) {
    update((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }
  function add(page: number, x: number, y: number) {
    const [w, h] = dimensions[tool]
    const next = {
      id: uid(),
      type: tool,
      label: types[tool],
      page,
      person,
      x: clamp(x - w / 2, 1 - w),
      y: clamp(y - h / 2, 1 - h),
      w,
      h,
    }
    update([...fields, next])
    select(next.id)
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.f.id !== e.currentTarget.id) return
    const box = e.currentTarget.parentElement!.getBoundingClientRect()
    change(d.f.id, {
      x: clamp(d.f.x + (e.clientX - d.left) / box.width, 1 - d.f.w),
      y: clamp(d.f.y + (e.clientY - d.top) / box.height, 1 - d.f.h),
    })
  }
  return (
    <main className="studio">
      <div className="row spread wrap">
        <button className="quiet" onClick={close}>
          <ArrowLeft />
          문서함
        </button>
        <b>PDF 템플릿 만들기</b>
        <button
          disabled={!asset || !fields.length || !title.trim() || conflict || task.busy}
          className="primary"
          onClick={() =>
            task.run(async () => {
              const f = await api<Form>('templates', { asset: asset?.id, count, fields, title })
              await done(f)
            })
          }
        >
          저장하고 요청 준비
        </button>
      </div>
      {!asset ? (
        <div className="box upload">
          <FileUp size={44} />
          <h1>서명할 문서를 선택하세요</h1>
          <p>
            PDF 1~12쪽 · 최대 5 MiB
            <br />
            암호, 기존 서명, 입력 양식, 주석이 없는 파일을 사용하세요.
          </p>
          <label className="filecheck primary">
            PDF 선택
            <input
              aria-label="PDF 선택"
              type="file"
              accept="application/pdf"
              disabled={task.busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) task.run(() => upload(f))
                e.target.value = ''
              }}
            />
          </label>
          <button disabled={task.busy} onClick={() => task.run(() => upload())}>
            예시 문서로 시작
          </button>
          {task.busy && <p>페이지를 확인하고 있습니다…</p>}
          <Alert text={task.error} />
        </div>
      ) : (
        <div className="desk">
          <aside className="box toolbox">
            <label>
              템플릿 이름
              <input value={title} maxLength={100} onChange={(e) => name(e.target.value)} />
            </label>
            <div className="twocol">
              <label>
                참여자 수
                <select
                  value={count}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (fields.some((f) => f.person >= n)) {
                      warn('제외할 참여자의 입력란을 먼저 삭제하세요.')
                      return
                    }
                    warn('')
                    number(n)
                    who(Math.min(person, n - 1))
                  }}
                >
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}명
                    </option>
                  ))}
                </select>
              </label>
              <label>
                배정 대상
                <select
                  value={person}
                  onChange={(e) => {
                    who(Number(e.target.value))
                    select('')
                  }}
                >
                  {Array.from({ length: count }, (_, i) => (
                    <option key={i} value={i}>
                      {i + 1}번
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <h3>채울 항목</h3>
            <div className="twocol">
              {(Object.keys(types) as Tool[]).map((k) => {
                const Icon = icons[k]
                return (
                  <button
                    className={tool === k ? 'selected' : ''}
                    key={k}
                    onClick={() => {
                      choose(k)
                      select('')
                    }}
                  >
                    <Icon />
                    {types[k]}
                  </button>
                )
              })}
            </div>
            <p>항목을 선택하고 문서 위를 누르세요. 한 명당 서명 또는 도장이 하나 이상 필요합니다.</p>
            {selected && (
              <div className="properties">
                <div className="row spread">
                  <b>
                    {selected.person + 1}번 · {types[selected.type]}
                  </b>
                  <button
                    className="icon danger"
                    aria-label="입력란 삭제"
                    onClick={() => {
                      update(fields.filter((f) => f.id !== active))
                      select('')
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
                <label>
                  항목 이름
                  <input
                    value={selected.label}
                    maxLength={40}
                    onChange={(e) => change(active, { label: e.target.value })}
                  />
                </label>
                {(['w', 'h'] as const).map((k) => (
                  <label key={k}>
                    {k === 'w' ? '너비' : '높이'}
                    <input
                      type="range"
                      min={k === 'w' ? 3 : 2}
                      max={k === 'w' ? 75 : 35}
                      value={Math.round(selected[k] * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100
                        change(
                          active,
                          k === 'w'
                            ? { w: v, x: clamp(selected.x, 1 - v) }
                            : { h: v, y: clamp(selected.y, 1 - v) },
                        )
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            <Alert text={conflict ? '겹친 입력란을 옮겨주세요.' : error || task.error} />
            <small>
              {fields.length}개 배치 · {asset.pages.length}쪽
            </small>
          </aside>
          <div className="papers">
            {asset.pages.map((p, i) => (
              <div key={i}>
                <small>
                  {i + 1} / {asset.pages.length}쪽
                </small>
                <div
                  className="sheet editable"
                  data-page={i}
                  onClick={(e) => {
                    if (e.currentTarget !== e.target) return
                    const r = e.currentTarget.getBoundingClientRect()
                    add(i, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
                  }}
                >
                  <img src={p.image} draggable={false} alt={i + 1 + '쪽'} />
                  {fields
                    .filter((f) => f.page === i)
                    .map((f) => (
                      <button
                        id={f.id}
                        key={f.id}
                        className={'field p' + (f.person % 4) + (active === f.id ? ' picked' : '')}
                        style={position(f)}
                        onClick={(e) => {
                          e.stopPropagation()
                          select(f.id)
                        }}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId)
                          drag.current = { f, left: e.clientX, top: e.clientY }
                          select(f.id)
                        }}
                        onPointerMove={move}
                        onPointerUp={() => (drag.current = null)}
                        onPointerCancel={() => (drag.current = null)}
                      >
                        <Move />
                        {f.person + 1} · {f.label}
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  )
}
