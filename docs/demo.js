// This page uses only fictional names and keeps its state in the current tab.
const $ = (s) => document.querySelector(s)
let en = location.search === '?en',
  stage = 0,
  kind = 0
const t = (ko, english) => (en ? english : ko)
const names = ['Hana Kim', 'Jin Park']
const marks = [],
  times = []
const doc = $('#paper'),
  ctx = doc.getContext('2d')
let version = 0
function draw() {
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, doc.width, doc.height)
  function line(text, x, y, size, bold = false, color = '#18343e', family = 'sans-serif') {
    ctx.fillStyle = color
    ctx.font = (bold ? '700 ' : '') + size + 'px ' + family
    ctx.fillText(text, x, y, 1040)
  }
  line('SIGNKIT KR     /     SAMPLE     01', 100, 118, 24, true, '#106759')
  line(t('디자인 작업물 인수 확인서', 'Design delivery receipt'), 100, 229, 63, true)
  line(
    t(
      '체험용 문서입니다. 실제 계약에 사용할 수 없습니다.',
      'Demonstration only. Do not use as a real agreement.',
    ),
    100,
    305,
    28,
  )
  const sections = [
    [
      t('납품 범위', 'Deliverables'),
      t(
        '소개 페이지 디자인 시안과 최종 이미지 파일 한 묶음',
        'One landing page design and a set of final image files.',
      ),
    ],
    [
      t('검토 내용', 'Review'),
      t(
        '두 참여자는 파일 목록과 작업물의 열람 가능 여부를 확인합니다.',
        'Both parties confirm they can access the files listed above.',
      ),
    ],
    [
      t('확인 및 서명', 'Acknowledgement'),
      t(
        '아래 이름은 예시이며 서명과 도장은 브라우저에서 생성됩니다.',
        'Names and marks are fictional and generated in this tab.',
      ),
    ],
  ]
  sections.forEach(([title, desc], i) => {
    const y = 394 + 205 * i
    ctx.fillStyle = '#c2d2d2'
    ctx.fillRect(100, y, 1040, 2)
    line('0' + (i + 1) + '   ' + title, 100, y + 75, 36, true)
    line(desc, 100, y + 140, 28)
  })
  names.forEach((name, i) => {
    const x = 100 + i * 536
    ctx.fillStyle = marks[i] ? '#f6faf9' : '#e6f4f1'
    ctx.fillRect(x, 1040, 504, 332)
    line((i ? t('인수자', 'Recipient') : t('전달자', 'Designer')) + '   /   ' + name, x + 30, 1105, 29, true)
    ctx.textAlign = 'center'
    if (marks[i] === 'sign') line(name, x + 252, 1240, 70, true, '#17395b', 'Georgia,serif')
    else if (marks[i] === 'stamp') {
      ctx.strokeStyle = '#ab3340'
      ctx.lineWidth = 5
      ctx.strokeRect(x + 90, 1167, 324, 94)
      line(name, x + 252, 1230, 48, true, '#ab3340', 'Georgia,serif')
    } else line(t('서명 대기', 'Awaiting signature'), x + 252, 1232, 33, false, '#427267')
    ctx.textAlign = 'left'
    if (times[i]) line(times[i], x + 30, 1338, 22)
  })
  line('SignKit KR   /   Demo only', 100, 1570, 26, true, '#106759')
  line(
    t(
      '가상 서명 · 인증서 기반 전자서명이나 본인 확인을 제공하지 않습니다.',
      'Simulated signatures only. No identity verification or digital certificates.',
    ),
    100,
    1630,
    24,
  )
}
function pdfBytes() {
  const jpeg = Uint8Array.from(atob(doc.toDataURL('image/jpeg', 0.94).split(',')[1]), (c) => c.charCodeAt(0))
  const chunks = [],
    pos = [0]
  let len = 0
  function push(v) {
    const b = typeof v === 'string' ? new TextEncoder().encode(v) : v
    chunks.push(b)
    len += b.length
  }
  function obj(n, s) {
    pos.push(len)
    push(n + ' 0 obj\n' + s + '\nendobj\n')
  }
  push('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>')
  obj(
    3,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img 4 0 R >> >> /Contents 5 0 R >>',
  )
  pos.push(len)
  push(
    '4 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      jpeg.length +
      ' >>\nstream\n',
  )
  push(jpeg)
  push('\nendstream\nendobj\n')
  const op = 'q 595 0 0 842 0 0 cm /Img Do Q'
  obj(5, '<< /Length ' + op.length + ' >>\nstream\n' + op + '\nendstream')
  const offset = len
  push('xref\n0 6\n0000000000 65535 f \n')
  for (const n of pos.slice(1)) push(String(n).padStart(10, '0') + ' 00000 n \n')
  push('trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n' + offset + '\n%%EOF\n')
  return new Blob(chunks, { type: 'application/pdf' })
}
function reset() {
  stage = 0
  kind = 0
  times.length = 0
  marks.length = 0
  render()
}
function render() {
  const id = ++version
  document.documentElement.lang = en ? 'en' : 'ko'
  $('#lang').textContent = t('English', '한국어')
  $('#badge').textContent = t('공개 체험', 'Demo')
  $('#guide').textContent = t('두 사람의 순차 서명', 'Two signers · Sequential')
  $('#heading').textContent = t('디자인 작업물 인수 확인서', 'Design delivery receipt')
  $('#reset').textContent = t('처음부터', 'Restart')
  $('#warning').textContent = t(
    '가상 문서와 예시 서명만 사용합니다. 입력 상태는 새로고침하면 사라집니다. 실제 계약은 설치형 앱에서 진행하세요.',
    'Only sample names and marks are used. Reload to clear this session. Use the self-hosted app for real documents.',
  )
  $('#install').textContent = t('설치 방법 보기 ↗', 'Installation guide ↗')
  const steps = [
    t('요청 준비', 'Prepare'),
    t('첫 번째 서명', 'First signature'),
    t('두 번째 서명', 'Second signature'),
    t('완료', 'Complete'),
  ]
  $('#step').innerHTML =
    '<small>0' +
    (stage + 1) +
    ' / 04　' +
    steps[stage] +
    '</small><div class="track">' +
    steps.map((_, i) => '<div class="' + (i <= stage ? 'on' : '') + '"></div>').join('') +
    '</div>'
  draw()
  const panel = $('#panel')
  if (!stage) {
    panel.innerHTML =
      '<h2>' +
      t('서명 순서를 확인하세요', 'Review signing order') +
      '</h2><p>' +
      t(
        '요청자와 두 참여자의 화면을 한 탭에서 차례대로 체험합니다.',
        'Walk through both sides of a request in one tab.',
      ) +
      '</p>' +
      names
        .map(
          (n, i) =>
            '<div class="entry"><b>0' +
            (i + 1) +
            '　' +
            n +
            '</b><span>' +
            (i ? t('인수자', 'Recipient') : t('전달자', 'Designer')) +
            '</span></div>',
        )
        .join('') +
      '<button id="next" class="primary">' +
      t('체험 시작 →', 'Start demo →') +
      '</button>'
    $('#next').onclick = () => {
      stage++
      render()
    }
  } else if (stage <= 2) {
    const n = names[stage - 1]
    panel.innerHTML =
      '<h2>' +
      n +
      '</h2><p>' +
      t('서류를 확인하고 예시 서명 방식을 고르세요.', 'Review the document and choose a sample mark.') +
      '</p><div class="flex"><button id="sign">' +
      t('이름 서명', 'Name') +
      '</button><button id="stamp">' +
      t('도장', 'Stamp') +
      '</button></div><div class="sign">' +
      n +
      '</div><label><input type="checkbox">' +
      t('내용을 확인했고 예시 서명을 적용합니다.', 'I reviewed this sample and want to apply the mark.') +
      '</label><button id="next" class="primary" disabled>' +
      t('서명 적용 →', 'Apply mark →') +
      '</button>'
    const select = (k) => {
      kind = k
      $('#stamp').classList.toggle('chosen', !!k)
      $('#sign').classList.toggle('chosen', !k)
      $('.sign').classList.toggle('stamp', !!k)
      $('input').checked = false
      $('#next').disabled = true
    }
    select(kind)
    $('#sign').onclick = () => select(0)
    $('#stamp').onclick = () => select(1)
    $('input').onchange = (e) => ($('#next').disabled = !e.target.checked)
    $('#next').onclick = () => {
      marks.push(kind ? 'stamp' : 'sign')
      times.push(new Date().toISOString())
      stage++
      kind = 1
      render()
    }
  } else {
    const file = pdfBytes()
    panel.innerHTML =
      '<h2>' +
      t('두 명 모두 서명했습니다', 'Both signers finished') +
      '</h2><p>' +
      t(
        '아래 해시와 내려받은 PDF의 SHA-256을 비교해 보세요.',
        'Compare this digest with the SHA-256 of your downloaded PDF.',
      ) +
      '</p><code>SHA-256</code><button id="download" class="primary">' +
      t('예시 PDF 받기', 'Download sample PDF') +
      '</button>'
    file
      .arrayBuffer()
      .then((b) => crypto.subtle.digest('SHA-256', b))
      .then((h) => {
        if (id === version)
          $('code').textContent = Array.from(new Uint8Array(h), (v) => v.toString(16).padStart(2, '0')).join(
            '',
          )
      })
    $('#download').onclick = () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(file)
      a.download = 'signkit-sample.pdf'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 15000)
    }
  }
}
$('#lang').onclick = () => {
  en = !en
  reset()
}
$('#reset').onclick = reset
render()
