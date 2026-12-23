import { randomBytes } from 'node:crypto'
import { openSync, closeSync, readFileSync, writeFileSync, fchmodSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Only append missing variables. The existing DATA_KEY must keep its original value.
const file = openSync('.env', 'r+')
try {
  const current = readFileSync(file, 'utf8')
  const env = parseEnv(current)
  if (!env.DATA_KEY || !env.ADMIN_TOKEN) throw Error('0.1 설정의 DATA_KEY와 ADMIN_TOKEN을 확인하세요.')
  const additions = []
  if (!('WORKSPACE_TOKEN' in env)) additions.push('WORKSPACE_TOKEN=' + randomBytes(32).toString('base64url'))
  if (!('ENABLE_LEGACY' in env)) additions.push('ENABLE_LEGACY=true')
  if (additions.length) {
    fchmodSync(file, 0o600)
    writeFileSync(file, '\n' + additions.join('\n') + '\n')
    console.log('누락된 설정을 추가했습니다. 기존 관리자 경로는 /legacy입니다.')
  } else console.log('추가할 설정이 없습니다.')
} finally {
  closeSync(file)
}
