import express from 'express'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createService } from '../stubs/api/service.js'
import { createClient } from '../stubs/api/gigachat.js'
import { createAuth } from '../stubs/api/auth.js'

const defaultOrigin = 'https://ift-1.brojs.ru'
const reject = (res, status, error) => res.status(status).json({ error })

// Limits apply to one Render instance. CORS is not authentication.
function limitPerMinute(maximum) {
  let count = 0, reset = 0
  return (req, res, next) => {
    const now = Date.now()
    if (now >= reset) {
      count = 0
      reset = now + 60_000
    }
    if (++count <= maximum) return next()
    res.set('Retry-After', String(Math.ceil((reset - now) / 1000)))
    return reject(res, 429, 'Слишком много запросов. Повторите через минуту.')
  }
}

export function createRenderApi(env, client = createClient(env)) {
  const app = express()
  app.disable('x-powered-by')
  const origins = new Set((env.CORS_ORIGINS || defaultOrigin).split(',').map(s => s.trim()).filter(Boolean))
  const code = (env.ATLAS_DEMO_CODE || '').trim()
  if (client.configured && (!/^[\x21-\x7e]{16,64}$/.test(code) ||
    [env.GIGACHAT_CREDENTIALS, env.GIGACHAT_AUTH_KEY].some(key => key?.trim().replace(/^Basic\s+/i, '') === code))) {
    throw Error('Задайте отдельный ATLAS_DEMO_CODE из 16–64 латинских букв, цифр или знаков без пробелов.')
  }
  const expected = Buffer.from(code)
  const sessions = new Map()
  const catalogue = createService({ AI_ENABLED: 'false' })
  const assistant = createService(env, client)
  const aiLimit = limitPerMinute(12)
  const auth = createAuth({ url: env.DATABASE_URL, file: env.ATLAS_USERS_FILE })
  const authLimit = limitPerMinute(20)
  app.use((req, res, next) => {
    const origin = req.get('Origin')
    res.vary('Origin')
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    if (origin && !origins.has(origin)) return reject(res, 403, 'Этот сайт не подключён к API.')
    if (origin) {
      res.set('Access-Control-Allow-Origin', origin)
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.set('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  app.get(['/','/api/health'], (req, res) => {
    res.json({ ok: true, service: 'travelplanner', apiVersion: 2, aiConfigured: client.configured })
  })
  app.use(express.json({limit: '128kb'}))
  app.post('/api/assistant/session', limitPerMinute(10), (req, res) => {
    const input = Buffer.from(typeof req.body?.code === 'string' ? req.body.code : '')
    if (!client.configured || !code || input.length !== expected.length || !timingSafeEqual(input, expected)) {
      return reject(res, 401, 'Проверь код доступа к демонстрации.')
    }
    const token = randomBytes(32).toString('hex')
    if (sessions.size >= 32) sessions.delete(sessions.keys().next().value)
    sessions.set(token, Date.now() + 4 * 60 * 60 * 1000)
    res.json({token})
  })
  // Учётные записи не связаны с кодом демонстрации GigaChat, поэтому маршруты стоят раньше его проверки.
  app.use('/api/auth', (req, res, next) => {
    const answer = async () => {
      try {
        if (req.method === 'POST' && !req.is('application/json')) return reject(res, 415, 'Ожидается JSON.')
        const {status, data} = await auth(req.method, '/auth' + req.path, req.body, req.get('Authorization'))
        res.status(status).json(data)
      } catch (error) { next(error) }
    }
    return ['/register', '/login'].includes(req.path) ? authLimit(req, res, answer) : answer()
  })
  app.use('/api', (req, res, next) => {
    const header = req.get('Authorization')
    const token = header?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
    const authorized = !!token && sessions.get(token) > Date.now()
    if (header && !authorized) return reject(res, 401, 'Сеанс истёк. Введи код доступа в чате ещё раз.')
    if (req.method === 'GET' && req.path === '/assistant/status') {
      return res.json({
        configured: authorized && client.configured,
        accessRequired: client.configured && !authorized,
        session: authorized,
        provider: 'GigaChat',
      })
    }
    if (req.method === 'POST' && !req.is('application/json')) return reject(res, 415, 'Ожидается JSON.')
    const answer = async () => {
      try {
        const handle = authorized ? assistant : catalogue
        const {status, data} = await handle(req.method, req.path, req.body)
        res.status(status).json(data)
      } catch (error) { next(error) }
    }
    if (authorized && req.method === 'POST') return aiLimit(req, res, answer)
    return answer()
  })
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.status === 413) return reject(res, 413, 'Слишком большой запрос.')
    if (err.status === 400) return reject(res, 400, 'Проверьте формат запроса.')
    return reject(res, 500, 'Ошибка сервера.')
  })
  return app
}
