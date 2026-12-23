import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const secret = () => randomBytes(32).toString('base64url')
writeFileSync(
  '.env',
  `ADMIN_TOKEN=${secret()}
DATA_KEY=${secret()}
PUBLIC_ORIGIN=http://127.0.0.1:3377
PORT=3377
DATA_DIR=./data
SMS_URL=
SMS_TOKEN=
`,
  { mode: 0o600, flag: 'wx' },
)
console.log(
  '.env에 관리자 키와 저장 키를 생성했습니다. SMS_URL과 SMS_TOKEN을 설정하고 파일을 안전하게 백업하세요.',
)
