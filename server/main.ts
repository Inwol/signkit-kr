import { Vault } from './contracts/db'
import { Contracts } from './contracts/service'
import { signedHook } from './contracts/delivery'
import { server } from './http'
import { Signing } from './service'
import { Store } from './store'
import { webhook, localArchive, objectArchive, driveArchive } from './providers'
import { requireThat } from './validate'

process.umask(0o077)
const env = process.env
const port = Number(env.PORT || 3377)
const url = new URL(env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + port)
requireThat(
  url.href === url.origin + '/' && (url.protocol === 'https:' || url.origin === 'http://127.0.0.1:' + port),
  'PUBLIC_ORIGIN을 확인하세요.',
)
const dir = env.DATA_DIR || 'data'
const notice = env.STORAGE_NOTICE?.trim() || undefined
const legacy = env.ENABLE_LEGACY === 'true'
const sms =
  env.SMS_URL || env.SMS_TOKEN || legacy ? webhook(env.SMS_URL || '', env.SMS_TOKEN || '') : undefined
requireThat(!(env.S3_BUCKET && env.DRIVE_FOLDER_ID), '원격 저장소 하나만 선택하세요.')
requireThat(!(env.S3_BUCKET || env.DRIVE_FOLDER_ID) || notice, '원격 저장소의 보관 안내를 설정하세요.')
const archive = env.DRIVE_FOLDER_ID
  ? driveArchive({
      clientId: env.DRIVE_CLIENT_ID || '',
      clientSecret: env.DRIVE_CLIENT_SECRET || '',
      refreshToken: env.DRIVE_REFRESH_TOKEN || '',
      folderId: env.DRIVE_FOLDER_ID,
    })
  : env.S3_BUCKET
    ? objectArchive(env.S3_BUCKET, env.S3_REGION || 'auto', env.S3_ENDPOINT)
    : localArchive(dir)
const db = new Store(dir, env.DATA_KEY || '')
const app = new Signing(db, {
  demo: false,
  origin: url.origin,
  cutoff: env.COURSE_CUTOFF === 'true',
  archive,
  sms:
    sms ||
    (async () => {
      throw new Error('SMS disabled')
    }),
  notice,
})
const root = env.WORKSPACE_TOKEN || ''
requireThat(root !== env.ADMIN_TOKEN && root !== env.DATA_KEY, '접근 키와 저장 키는 서로 달라야 합니다.')
const secrets = [
  root,
  env.DATA_KEY,
  env.ADMIN_TOKEN,
  env.EVENT_SECRET,
  env.NOTIFY_SECRET,
  env.SMS_TOKEN,
].filter(Boolean)
requireThat(new Set(secrets).size === secrets.length, '키는 용도별로 별도 설정하세요.')
requireThat(
  !!env.EVENT_URL === !!env.EVENT_SECRET && !!env.NOTIFY_URL === !!env.NOTIFY_SECRET,
  '웹훅의 URL과 비밀키를 함께 설정하세요.',
)
const contracts = new Contracts(new Vault(dir, db), {
  origin: url.origin,
  demo: false,
  root,
  legacy,
  archive,
  sms,
  notice,
  event: env.EVENT_URL ? signedHook(env.EVENT_URL, env.EVENT_SECRET || '') : undefined,
  notify: env.NOTIFY_URL ? signedHook(env.NOTIFY_URL, env.NOTIFY_SECRET || '') : undefined,
})
setInterval(() => void contracts.flush().catch(() => console.warn('SignKit queue unavailable')), 5000).unref()
server(app, legacy ? env.ADMIN_TOKEN || '' : root, contracts).listen(
  port,
  process.env.SIGNKIT_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1',
  () => console.log('SignKit KR · ' + url.origin),
)
