import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const secret = () => randomBytes(32).toString('base64url')
writeFileSync(
  '.env',
  `WORKSPACE_TOKEN=${secret()}
ENABLE_LEGACY=false
ADMIN_TOKEN=${secret()}
DATA_KEY=${secret()}
PUBLIC_ORIGIN=http://127.0.0.1:3377
PORT=3377
DATA_DIR=./data
SMS_URL=
SMS_TOKEN=
`,
  { mode: 0o600, flag: 'wx' },
)
console.log('.env에 사용자 키와 저장 키를 생성했습니다. WORKSPACE_TOKEN으로 로그인하세요.')
