const fs = require('node:fs')
const path = require('node:path')

const MAX_USERS = 1000
const MAX_SESSIONS = 2000
const MAX_TRIPS = 24

// Без DATABASE_URL: память и, если задан файл, пользователи в нём.
function createMemoryStore(file) {
  let stored = []
  if (file) {
    try { stored = JSON.parse(fs.readFileSync(file, 'utf8')) }
    catch (e) { if (e.code !== 'ENOENT') throw e }
  }
  const users = new Map(stored.map(u => [u.email, u]))
  const sessions = new Map()
  const trips = new Map()

  function save() {
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify([...users.values()]), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
  }

  return {
    async findUser(email) { return users.get(email) || null },
    async countUsers() { return users.size },
    async createUser(user) {
      if (users.has(user.email)) return false
      users.set(user.email, user)
      try { save() } catch (e) { users.delete(user.email); throw e }
      return true
    },
    async createSession(hash, userId, expires) {
      if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value)
      sessions.set(hash, { userId, expires })
    },
    async sessionUser(hash) {
      const session = sessions.get(hash)
      if (!session || session.expires <= Date.now()) return null
      return [...users.values()].find(u => u.id === session.userId) || null
    },
    async deleteSession(hash) { sessions.delete(hash) },
    async listTrips(userId) { return [...(trips.get(userId) || [])] },
    async saveTrip(userId, trip) {
      const rest = (trips.get(userId) || []).filter(t => t.id !== trip.id)
      trips.set(userId, [trip, ...rest].slice(0, MAX_TRIPS))
    },
    async deleteTrip(userId, id) {
      trips.set(userId, (trips.get(userId) || []).filter(t => t.id !== id))
    },
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  salt text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash char(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS trips (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id text NOT NULL,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);`

function createPostgresStore(connectionString) {
  const { Pool } = require('pg')
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 15000, max: 5 })
  // Neon закрывает простаивающие соединения: без обработчика это уронило бы сервер.
  pool.on('error', error => console.error('Postgres:', error.code || error.name))
  let ready
  const query = async (text, values) => {
    ready ||= pool.query(SCHEMA).catch(error => { ready = undefined; throw error })
    await ready
    return pool.query(text, values)
  }

  return {
    async findUser(email) {
      return (await query('SELECT id, name, email, salt, hash FROM users WHERE email = $1', [email])).rows[0] || null
    },
    async countUsers() { return (await query('SELECT count(*)::int AS n FROM users')).rows[0].n },
    async createUser({ id, name, email, salt, hash }) {
      const result = await query(
        'INSERT INTO users (id, name, email, salt, hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING',
        [id, name, email, salt, hash])
      return result.rowCount === 1
    },
    async createSession(hash, userId, expires) {
      await query('DELETE FROM sessions WHERE expires_at <= now()')
      await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [hash, userId, new Date(expires)])
    },
    async sessionUser(hash) {
      return (await query(
        `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash])).rows[0] || null
    },
    async deleteSession(hash) { await query('DELETE FROM sessions WHERE token_hash = $1', [hash]) },
    async listTrips(userId) {
      return (await query('SELECT data FROM trips WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2', [userId, MAX_TRIPS]))
        .rows.map(row => row.data)
    },
    async saveTrip(userId, trip) {
      await query(
        `INSERT INTO trips (user_id, id, data) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [userId, trip.id, JSON.stringify(trip)])
      await query(
        `DELETE FROM trips WHERE user_id = $1 AND id IN
         (SELECT id FROM trips WHERE user_id = $1 ORDER BY updated_at DESC OFFSET $2)`, [userId, MAX_TRIPS])
    },
    async deleteTrip(userId, id) { await query('DELETE FROM trips WHERE user_id = $1 AND id = $2', [userId, id]) },
    async close() { await pool.end() },
  }
}

const createStore = ({ url, file } = {}) => (url ? createPostgresStore(url) : createMemoryStore(file))

module.exports = { createStore, MAX_USERS }
