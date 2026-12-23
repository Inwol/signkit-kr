import type { Contracts } from './contracts/service'
import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ZodError } from 'zod'
import { type Signing } from './service'
import { matches } from './store'
import { Problem, requireThat } from './validate'

async function json(req: IncomingMessage) {
  requireThat(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'JSON 요청이 필요합니다.',
    415,
  )
  let n = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    n += chunk.length
    requireThat(n <= 4 * 1024 * 1024, '요청은 최대 4MB입니다.', 413)
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString())
    if (data && typeof data === 'object') return data
  } catch {}
  throw new Problem('입력을 확인하세요.')
}

export function server(app: Signing, adminToken: string, contracts?: Contracts) {
  requireThat(/^[A-Za-z0-9_-]{32,128}$/.test(adminToken), 'ADMIN_TOKEN을 설정하세요.')
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; base-uri 'none'; script-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
    )
    const reply = (data: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    const download = async (id: string) => {
      const pdf = await app.download(id)
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="signed-' + id + '.pdf"',
      })
      res.end(pdf)
    }
    try {
      const origin = app.config.origin
      requireThat(req.headers.host === new URL(origin).host, '접속 주소를 확인하세요.', 403)
      requireThat(!req.headers.origin || req.headers.origin === origin, '요청 출처를 확인하세요.', 403)
      const url = new URL(req.url || '/', origin)
      const path = url.pathname
      const get = req.method === 'GET'
      requireThat(get || req.method === 'POST', '지원하지 않는 메서드입니다.', 405)
      if (!path.startsWith('/api/')) {
        const file =
          contracts && ['/', '/s', '/join'].includes(path)
            ? 'workspace.html'
            : ['/', '/sign', '/legacy'].includes(path)
              ? 'index.html'
              : path.slice(1)
        requireThat(
          get &&
            /^((?:index|workspace)\.html|(?:app|workspace)\.(js|css)|fonts\.css|Esign[A-Za-z]+(\.woff2|-LICENSE\.txt))$/.test(
              file,
            ),
          '페이지가 없습니다.',
          404,
        )
        const mime = (
          {
            html: 'text/html; charset=utf-8',
            js: 'text/javascript',
            css: 'text/css',
            woff2: 'font/woff2',
            txt: 'text/plain',
          } as Record<string, string>
        )[file.split('.').pop()!]
        const asset = await readFile(join('dist', file))
        res.writeHead(200, { 'Content-Type': mime })
        res.end(asset)
        return
      }
      const ip = req.socket.remoteAddress || 'unknown'
      const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1] || ''
      const actor = {
        ip,
        agent: req.headers['user-agent'] || '',
        session: String(req.headers['x-sign-session'] || ''),
      }
      if (contracts && path.startsWith('/api/v2/')) {
        const route = path.slice(8)
        app.db.limit('v2:entry:' + ip, 900, 60000, app.now())
        let data: unknown
        if (!get && route === 'assets') {
          contracts.auth(token)
          requireThat(req.headers['content-type'] === 'application/pdf', 'PDF 형식만 지원합니다.', 415)
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of req) {
            size += chunk.length
            requireThat(size <= 5242880, '최대 5 MiB입니다.', 413)
            chunks.push(chunk)
          }
          data = Buffer.concat(chunks)
        } else if (!get) data = await json(req)
        const result = await contracts.route(route, token, actor, data)
        if (Buffer.isBuffer(result)) {
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="signkit.pdf"',
          })
          res.end(result)
          return
        }
        return reply(result)
      }
      if (contracts && !contracts.cfg.legacy) throw new Problem('호환 모드가 꺼져 있습니다.', 404)
      if (path === '/api/info' && get) return reply({ demo: app.config.demo })
      if (path.startsWith('/api/admin/')) {
        if (!token || !matches(token, adminToken)) {
          app.db.limit('admin:' + ip, 20, 600000, app.now())
          throw new Problem('관리자 키를 확인하세요.', 401)
        }
        if (!get && path === '/api/admin/enrollments') return reply(app.sync(await json(req), ip))
        if (path === '/api/admin/template')
          return reply(get ? app.db.latest() : app.saveTemplate(await json(req)))
        if (path === '/api/admin/requests') {
          if (!get) return reply(app.create(await json(req), ip), 201)
          const page = Number(url.searchParams.get('page') || 0)
          requireThat(Number.isSafeInteger(page) && page >= 0 && page < 100000, '페이지 번호를 확인하세요.')
          return reply(app.list(page))
        }
        const route = path.match(/^\/api\/admin\/requests\/([a-f0-9-]{36})(?:\/(cancel|reissue|pdf|retry))?$/)
        if (route) {
          const [, id, op] = route
          if (get && !op) return reply(app.admin(id))
          if (get && op === 'pdf') {
            await download(id)
            return
          }
          if (!get && (op === 'cancel' || op === 'reissue'))
            return reply(app.revise(id, op, await json(req), ip))
          if (!get && op === 'retry') {
            await app.archive(id)
            return reply(app.admin(id))
          }
        }
      }
      if (path === '/api/sign' || path === '/api/sign/pdf') {
        requireThat(token && /^[\w-]{32,128}$/.test(actor.session), '서명 링크를 확인하세요.', 401)
        app.db.limit('entry:' + ip, 800, 60000, app.now())
        app.db.limit('sign:' + token, 180, 60000, app.now())
        if (get && path.endsWith('/pdf')) {
          const view = app.view(token, actor)
          requireThat(view.verified, '인증했던 브라우저에서 30분 안에 다운로드하세요.', 403)
          await download(view.id)
          return
        }
        if (path === '/api/sign')
          return reply(get ? app.view(token, actor) : await app.act(token, await json(req), actor))
      }
      throw new Problem('요청 경로가 없습니다.', 404)
    } catch (error) {
      if (error instanceof Problem) return reply({ error: error.message }, error.status)
      if (error instanceof ZodError) return reply({ error: '입력 형식과 필수 항목을 확인하세요.' }, 400)
      reply({ error: '처리 중 오류가 발생했습니다. 관리자에게 문의하세요.' }, 500)
    }
  })
}
