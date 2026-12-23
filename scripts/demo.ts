import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { server } from '../server/http'
import { Store, randomToken } from '../server/store'
import { Signing } from '../server/service'
import { localArchive } from '../server/providers'

const dir = mkdtempSync(join(tmpdir(), 'signkit-demo-'))
const token = randomToken()
const port = Number(process.env.DEMO_PORT || 3377)
const origin = 'http://127.0.0.1:' + port
const db = new Store(dir, randomToken())
const app = new Signing(db, {
  demo: true,
  origin,
  archive: localArchive(dir),
  sms: async () => {
    throw new Error('Demo only')
  },
})
app.create(
  ['한예시', '윤가상'].map((name, i) => ({
    profile: {
      name,
      phone: '0100000000' + i,
      courseName: ['데이터 분석 기초', '시각 디자인 실습'][i],
      courseRound: '1',
    },
  })),
  'demo',
)
const http = server(app, token)
http.listen(port, '127.0.0.1', () => {
  console.log('연습 모드 · 가상 데이터만 사용하세요. 종료 시 임시 폴더를 삭제합니다.')
  console.log('관리자 화면 열기  ' + origin + '/#' + token)
})
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () =>
    http.close(() => {
      db.close()
      rmSync(dir, { recursive: true, force: true })
      process.exit(0)
    }),
  )
