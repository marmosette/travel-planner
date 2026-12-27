const { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { promisify } = require('node:util')

const derive = promisify(scrypt)
const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const MAX_USERS = 1000
const MAX_SESSIONS = 2000

const reply = (status, data) => ({ status, data })
const fail = (status, error) => reply(status, { error })
const digest = token => createHash('sha256').update(token).digest('hex')
const publicUser = ({ id, name, email }) => ({ id, name, email })

function createAuth({ file } = {}) {
  let stored = []
  if (file) {
    try { stored = JSON.parse(fs.readFileSync(file, 'utf8')) }
    catch (e) { if (e.code !== 'ENOENT') throw e }
  }
  const users = new Map(stored.map(u => [u.email, u]))
  const pending = new Set()
  const sessions = new Map()

  function save() {
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify([...users.values()]), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
  }

  function open(user, status) {
    const token = randomBytes(32).toString('hex')
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value)
    sessions.set(digest(token), { email: user.email, expires: Date.now() + SESSION_MS })
    return reply(status, { token, user: publicUser(user) })
  }

  async function register(body) {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (name.length < 2 || name.length > 60) return fail(400, 'Имя: от 2 до 60 символов.')
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Проверьте адрес почты.')
    if (password.length < 8 || password.length > 128) return fail(400, 'Пароль: от 8 до 128 символов.')
    if (users.has(email) || pending.has(email)) return fail(409, 'Эта почта уже зарегистрирована.')
    if (users.size + pending.size >= MAX_USERS) return fail(503, 'Регистрация временно закрыта.')
    pending.add(email)
    try {
      const salt = randomBytes(16).toString('hex')
      const hash = (await derive(password, salt, 64)).toString('hex')
      const user = { id: randomUUID(), name, email, salt, hash }
      users.set(email, user)
      try { save() } catch (e) { users.delete(email); throw e }
      return open(user, 201)
    } finally { pending.delete(email) }
  }

  async function login(body) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    const wrong = fail(401, 'Неверная почта или пароль.')
    if (!password || password.length > 128) return wrong
    const user = users.get(email)
    // Хеш считается и для неизвестной почты, чтобы время ответа её не выдавало.
    const actual = await derive(password, user?.salt || 'missing-user', 64)
    if (!user || !timingSafeEqual(actual, Buffer.from(user.hash, 'hex'))) return wrong
    return open(user, 200)
  }

  return async function handle(method, route, body, authorization) {
    if (method === 'POST' && route === '/auth/register') return register(body)
    if (method === 'POST' && route === '/auth/login') return login(body)
    const token = /^Bearer ([0-9a-f]{64})$/.exec(authorization || '')?.[1]
    const key = token ? digest(token) : ''
    if (method === 'POST' && route === '/auth/logout') {
      sessions.delete(key)
      return reply(200, { ok: true })
    }
    if (method === 'GET' && route === '/auth/me') {
      const session = sessions.get(key)
      const user = session && session.expires > Date.now() ? users.get(session.email) : null
      return user ? reply(200, { user: publicUser(user) }) : fail(401, 'Войдите ещё раз.')
    }
    return fail(404, 'Метод не найден')
  }
}

module.exports = { createAuth }
