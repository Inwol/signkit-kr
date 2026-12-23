import { get } from 'node:http'
const req = get(
  {
    host: '127.0.0.1',
    port: 3377,
    path: '/',
    headers: { Host: new URL(process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:3377').host },
  },
  (r) => {
    r.resume()
    process.exitCode = r.statusCode === 200 ? 0 : 1
  },
)
req.setTimeout(3000, () => req.destroy())
req.on('error', () => {
  process.exitCode = 1
})
