import express from 'express'
import { createService } from '../stubs/api/service.js'
import { createClient } from '../stubs/api/gigachat.js'
import { createAuth } from '../stubs/api/auth.js'
import { createPhotos } from '../stubs/api/photos.js'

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
  const catalogue = createService({ AI_ENABLED: 'false' })
  const assistant = createService(env, client)
  const aiLimit = limitPerMinute(12)
  // Зарегистрироваться может кто угодно, поэтому квота GigaChat ограничена на человека и на весь сервер.
  const usage = new Map()
  const allow = userId => {
    const day = new Date().toISOString().slice(0, 10)
    if (usage.day !== day) { usage.clear(); usage.day = day; usage.total = 0 }
    const count = usage.get(userId) || 0
    if (count >= 30 || usage.total >= 200) return false
    usage.set(userId, count + 1)
    usage.total++
    return true
  }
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
  const photos = createPhotos({ key: env.UNSPLASH_ACCESS_KEY })
  app.get('/api/photos/:country/:city?', async (req, res, next) => {
    try {
      const {status, data} = await photos(req.params.country, req.params.city)
      res.status(status).json(data)
    } catch (error) { next(error) }
  })
  // Маршруты учётных записей.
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
  app.use('/api', async (req, res, next) => {
    let user
    try {
      // Без действующего входа запрос обслуживается как гостевой: только каталог.
      const header = req.get('Authorization')
      if (header) user = (await auth('GET', '/auth/me', undefined, header)).data.user
    } catch (error) { return next(error) }
    const authorized = Boolean(user) && client.configured
    if (req.method === 'GET' && req.path === '/assistant/status') {
      return res.json({
        configured: authorized,
        accessRequired: client.configured && !authorized,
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
    if (authorized && req.method === 'POST') {
      return aiLimit(req, res, () => allow(user.id) ? answer() : reject(res, 429, 'Дневной лимит запросов к ИИ исчерпан.'))
    }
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
