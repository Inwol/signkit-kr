import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, Plus, Save, Trash2 } from 'lucide-react'
import {
  dateKst,
  newSection,
  renderSections,
  type SigningSection,
  type SigningTemplate,
} from '../shared/model'
import { TemplateEditor } from './Editor'
import { api, Alert, Modal, useTask } from './common'

export function Templates({
  current,
  onSave,
}: {
  current: SigningTemplate
  onSave: (t: SigningTemplate) => void
}) {
  const [value, set] = useState(current),
    [idx, select] = useState(0)
  const [preview, show] = useState(false),
    [saved, done] = useState(false)
  const task = useTask()
  const sections = value.sections,
    section = sections[idx]
  function change(delta: Partial<SigningTemplate>) {
    done(false)
    set({ ...value, ...delta })
  }
  function update(delta: Partial<SigningSection>) {
    change({ sections: sections.map((s, i) => (i === idx ? { ...s, ...delta } : s)) })
  }
  function move(direction: number) {
    const list = [...sections]
    list.splice(idx, 1)
    list.splice(idx + direction, 0, section)
    change({ sections: list })
    select(idx + direction)
  }
  function add() {
    change({
      sections: [...sections, newSection(crypto.randomUUID(), '새 서류', '안내할 내용을 여기에 작성하세요.')],
    })
    select(sections.length)
  }
  return (
    <>
      <div className="row spread wrap title">
        <div>
          <div className="meta">버전 {current.version}</div>
          <h1>서식 편집</h1>
          <p>저장 후 새로 발급하는 요청에 적용됩니다.</p>
        </div>
        <div className="row">
          <button onClick={() => show(true)}>
            <Eye />
            미리보기
          </button>
          <button
            className="primary"
            disabled={task.busy || value === current}
            onClick={() =>
              task.run(async () => {
                const next = await api<SigningTemplate>('admin/template', value)
                onSave(next)
                set(next)
                done(true)
              })
            }
          >
            <Save />
            버전 저장
          </button>
        </div>
      </div>
      <Alert text={task.error} />
      {saved && (
        <p role="status" className="notice">
          새 서식이 저장됐습니다.
        </p>
      )}
      <div className="columns">
        <div className="box side">
          <label>
            묶음 이름
            <input value={value.title} onChange={(e) => change({ title: e.target.value })} />
          </label>
          <h3>서류 순서</h3>
          {sections.map((s, i) => (
            <button key={s.id} className={i === idx ? 'item selected' : 'item'} onClick={() => select(i)}>
              {i + 1}. {s.title}
            </button>
          ))}
          <button className="wide" disabled={sections.length >= 20} onClick={add}>
            <Plus />
            서류 추가
          </button>
        </div>
        <div className="box edit">
          <div className="row wrap">
            <input
              className="grow"
              aria-label="서류 제목"
              value={section.title}
              onChange={(e) => update({ title: e.target.value })}
            />
            <select
              aria-label="확인 종류"
              value={section.kind}
              onChange={(e) => update({ kind: e.target.value as SigningSection['kind'] })}
            >
              <option value="acknowledgement">확인</option>
              <option value="consent">동의</option>
            </select>
            <button aria-label="위로" onClick={() => move(-1)} disabled={idx === 0}>
              <ArrowUp />
            </button>
            <button aria-label="아래로" onClick={() => move(1)} disabled={idx === sections.length - 1}>
              <ArrowDown />
            </button>
            <button
              className="danger"
              aria-label="서류 삭제"
              disabled={sections.length === 1}
              onClick={() => {
                if (confirm('이 서류를 묶음에서 뺄까요?')) {
                  change({ sections: sections.filter((_, i) => i !== idx) })
                  select(Math.max(0, idx - 1))
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
          <p>각 서류에는 이름과 서명일, 서명·도장 입력란이 필요합니다.</p>
          <TemplateEditor
            key={section.id}
            document={section.document}
            onChange={(document) => update({ document })}
          />
        </div>
      </div>
      {preview && (
        <Modal title="서식 미리보기" close={() => show(false)}>
          <div
            className="preview"
            dangerouslySetInnerHTML={{
              __html: renderSections(
                value,
                {
                  name: '한예시',
                  phone: '01000000000',
                  courseName: '예시 과정',
                  courseRound: '1',
                  courseStart: dateKst(),
                  courseEnd: dateKst(),
                },
                dateKst(),
              ),
            }}
          />
        </Modal>
      )}
    </>
  )
}
