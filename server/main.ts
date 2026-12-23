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
const sms = webhook(env.SMS_URL || '', env.SMS_TOKEN || '')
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
  sms,
  notice,
})
server(app, env.ADMIN_TOKEN || '').listen(port, '127.0.0.1', () => console.log('SignKit KR · ' + url.origin))
