const { createAuth } = require('../stubs/api/auth')
const { createStore } = require('../stubs/api/store')

const trip = id => ({ id, title: 'T', days: [], budget: { total: 1 }, country: { id: 'italy' } })
const person = email => ({ name: 'Фауст', email, password: 'wertherwerther' })

// Тот же сценарий для памяти и, если задан TEST_DATABASE_URL, для настоящего Postgres.
const targets = [['memory', undefined]]
if (process.env.TEST_DATABASE_URL) targets.push(['postgres', process.env.TEST_DATABASE_URL])

describe.each(targets)('accounts in %s', (name, url) => {
  const store = createStore({ url })
  const auth = createAuth({ store })
  const suffix = `${Date.now()}-${name}@example.com`
  afterAll(() => store.close?.())

  const signUp = async prefix => {
    const { status, data } = await auth('POST', '/auth/register', person(prefix + suffix))
    expect(status).toBe(201)
    return 'Bearer ' + data.token
  }

  test('each user sees and deletes only their own trips', async () => {
    const first = await signUp('a')
    const second = await signUp('b')
    expect((await auth('POST', '/auth/register', person('a' + suffix))).status).toBe(409)
    expect((await auth('POST', '/auth/trips', { trip: trip('one') }, first)).status).toBe(200)
    await auth('POST', '/auth/trips', { trip: trip('one') }, first)
    expect((await auth('GET', '/auth/trips', undefined, first)).data.trips).toEqual([trip('one')])
    expect((await auth('GET', '/auth/trips', undefined, second)).data.trips).toEqual([])
    await auth('POST', '/auth/trips/delete', { id: 'one' }, second)
    expect((await auth('GET', '/auth/trips', undefined, first)).data.trips).toHaveLength(1)
    await auth('POST', '/auth/trips/delete', { id: 'one' }, first)
    expect((await auth('GET', '/auth/trips', undefined, first)).data.trips).toEqual([])
  })

  test('rejects guests and broken input, keeps at most 24 trips, forgets logged out sessions', async () => {
    const token = await signUp('c')
    expect((await auth('GET', '/auth/trips')).status).toBe(401)
    expect((await auth('POST', '/auth/trips', { trip: { id: 1 } }, token)).status).toBe(400)
    expect((await auth('POST', '/auth/trips/delete', {}, token)).status).toBe(400)
    expect((await auth('GET', '/auth/trips/delete', undefined, token)).status).toBe(404)
    for (let i = 0; i < 26; i++) await auth('POST', '/auth/trips', { trip: trip('t' + i) }, token)
    expect((await auth('GET', '/auth/trips', undefined, token)).data.trips).toHaveLength(24)
    expect((await auth('POST', '/auth/login', person('c' + suffix))).status).toBe(200)
    await auth('POST', '/auth/logout', {}, token)
    expect((await auth('GET', '/auth/trips', undefined, token)).status).toBe(401)
  })
})
