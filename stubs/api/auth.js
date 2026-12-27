const { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } = require('node:crypto')
const { promisify } = require('node:util')
const { createStore, MAX_USERS } = require('./store')

const derive = promisify(scrypt)
const SESSION_MS = 7 * 24 * 60 * 60 * 1000

const reply = (status, data) => ({ status, data })
const fail = (status, error) => reply(status, { error })
const digest = token => createHash('sha256').update(token).digest('hex')
const publicUser = ({ id, name, email }) => ({ id, name, email })

function createAuth({ file, url, store = createStore({ url, file }) } = {}) {
  const pending = new Set()

  async function open(user, status) {
    const token = randomBytes(32).toString('hex')
    await store.createSession(digest(token), user.id, Date.now() + SESSION_MS)
    return reply(status, { token, user: publicUser(user) })
  }

  async function trips(method, route, body, key) {
    const user = await store.sessionUser(key)
    if (!user) return fail(401, 'Войдите ещё раз.')
    if (method === 'GET' && route === '/auth/trips') return reply(200, { trips: await store.listTrips(user.id) })
    if (method === 'POST' && route === '/auth/trips') {
      const trip = body?.trip
      const valid = trip && typeof trip.id === 'string' && trip.id.length <= 100 && typeof trip.title === 'string'
        && Array.isArray(trip.days) && trip.budget && trip.country && JSON.stringify(trip).length <= 120_000
      if (!valid) return fail(400, 'Некорректный маршрут.')
      await store.saveTrip(user.id, trip)
      return reply(200, { ok: true })
    }
    if (method === 'POST' && route === '/auth/trips/delete') {
      if (typeof body?.id !== 'string') return fail(400, 'Не указан маршрут.')
      await store.deleteTrip(user.id, body.id)
      return reply(200, { ok: true })
    }
    return fail(404, 'Метод не найден')
  }

  async function register(body) {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (name.length < 2 || name.length > 60) return fail(400, 'Имя: от 2 до 60 символов.')
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Проверьте адрес почты.')
    if (password.length < 8 || password.length > 128) return fail(400, 'Пароль: от 8 до 128 символов.')
    if (pending.has(email)) return fail(409, 'Эта почта уже зарегистрирована.')
    pending.add(email)
    try {
      if (await store.findUser(email)) return fail(409, 'Эта почта уже зарегистрирована.')
      if (await store.countUsers() >= MAX_USERS) return fail(503, 'Регистрация временно закрыта.')
      const salt = randomBytes(16).toString('hex')
      const hash = (await derive(password, salt, 64)).toString('hex')
      const user = { id: randomUUID(), name, email, salt, hash }
      if (!await store.createUser(user)) return fail(409, 'Эта почта уже зарегистрирована.')
      return await open(user, 201)
    } finally { pending.delete(email) }
  }

  async function login(body) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    const wrong = fail(401, 'Неверная почта или пароль.')
    if (!password || password.length > 128) return wrong
    const user = await store.findUser(email)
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
      await store.deleteSession(key)
      return reply(200, { ok: true })
    }
    if (method === 'GET' && route === '/auth/me') {
      const user = await store.sessionUser(key)
      return user ? reply(200, { user: publicUser(user) }) : fail(401, 'Войдите ещё раз.')
    }
    if (route.startsWith('/auth/trips')) return trips(method, route, body, key)
    return fail(404, 'Метод не найден')
  }
}

module.exports = { createAuth }
