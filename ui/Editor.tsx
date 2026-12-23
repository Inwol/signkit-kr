'use client'
import { useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { Node, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { fieldLabels, type RichNode } from '../shared/model'
const Field = Node.create({
  name: 'mergeField',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { key: { default: 'name', parseHTML: (el) => el.getAttribute('data-field') } }
  },
  parseHTML() {
    return [{ tag: 'span[data-field]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-field': HTMLAttributes.key, class: 'esign-field-chip' }),
      fieldLabels[HTMLAttributes.key as keyof typeof fieldLabels] || '자동 입력',
    ]
  },
})
export function TemplateEditor({
  document,
  onChange,
}: {
  document: RichNode
  onChange: (document: RichNode) => void
}) {
  const [tools, setTools] = useState('글자')
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: false, codeBlock: false, code: false }),
      TableKit.configure({ table: { resizable: true } }),
      Image.configure({ allowBase64: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Field,
    ],
    content: document,
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichNode),
    editorProps: { attributes: { class: 'esign-document esign-editable', 'aria-label': '서류 본문 편집' } },
  })
  if (!editor) return <p>편집기를 준비하고 있습니다…</p>
  const button = (label: string, action: () => void, active = false) => (
    <button type="button" className={active ? 'selected' : ''} onClick={action}>
      {label}
    </button>
  )
  return (
    <div className="esign-editor">
      <div className="esign-editor-toolbar" role="toolbar" aria-label="서식 편집 도구">
        <div className="tool-groups">
          {['글자', '표', '자동 입력'].map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={tools === v}
              className={v === tools ? 'selected' : ''}
              onClick={() => setTools(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="tool-group" data-active={tools === '글자'}>
          {button('굵게', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
          {button('기울임', () => editor.chain().focus().toggleItalic().run())}
          {button('밑줄', () => editor.chain().focus().toggleUnderline().run())}
          {button('소제목', () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
          {button('본문', () => editor.chain().focus().setParagraph().run())}
          {button('목록', () => editor.chain().focus().toggleBulletList().run())}
          {button('왼쪽', () => editor.chain().focus().setTextAlign('left').run())}
          {button('가운데', () => editor.chain().focus().setTextAlign('center').run())}
          {button('오른쪽', () => editor.chain().focus().setTextAlign('right').run())}
        </div>
        <div className="tool-group" data-active={tools === '표'}>
          {button('표 넣기', () =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
          )}
          {button('행 추가', () => editor.chain().focus().addRowAfter().run())}
          {button('열 추가', () => editor.chain().focus().addColumnAfter().run())}
          {button('셀 합치기', () => editor.chain().focus().mergeCells().run())}
          {button('셀 나누기', () => editor.chain().focus().splitCell().run())}
          {button('행 삭제', () => editor.chain().focus().deleteRow().run())}
          {button('표 삭제', () => editor.chain().focus().deleteTable().run())}
        </div>
        <div className="tool-group" data-active={tools === '자동 입력'}>
          <label className="esign-upload-label">
            이미지 넣기
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                if (f.size > 2 * 1024 * 1024) {
                  alert('2MB 이하 이미지를 선택해주세요.')
                  return
                }
                const reader = new FileReader()
                reader.onload = () =>
                  editor
                    .chain()
                    .focus()
                    .setImage({ src: String(reader.result), alt: f.name })
                    .run()
                reader.readAsDataURL(f)
                e.target.value = ''
              }}
            />
          </label>
          <select
            aria-label="자동 입력 항목 넣기"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value)
                editor
                  .chain()
                  .focus()
                  .insertContent({ type: 'mergeField', attrs: { key: e.target.value } })
                  .run()
              e.target.value = ''
            }}
          >
            <option value="">자동 입력 항목 넣기</option>
            {Object.entries(fieldLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {button('실행 취소', () => editor.chain().focus().undo().run())}
        {button('다시 실행', () => editor.chain().focus().redo().run())}
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
