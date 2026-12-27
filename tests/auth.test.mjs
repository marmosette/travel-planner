import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAuth } from '../stubs/api/auth.js'
import { createRenderApi } from '../server/render-api.mjs'

const person = { name: 'Фауст', email: 'Faust@Example.com', password: 'wertherwerther' }

test('register, login, session and logout', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'atlas-'))
  const file = path.join(directory, 'users.json')
  try {
    const auth = createAuth({ file })
    const created = await auth('POST', '/auth/register', person)
    assert.equal(created.status, 201)
    assert.equal(created.data.user.email, 'faust@example.com')
    assert.ok(!readFileSync(file, 'utf8').includes(person.password))
    assert.equal((await auth('POST', '/auth/register', person)).status, 409)
    assert.equal((await auth('POST', '/auth/login', { ...person, password: 'wrong-password' })).status, 401)
    const header = 'Bearer ' + created.data.token
    assert.equal((await auth('GET', '/auth/me', undefined, header)).status, 200)
    await auth('POST', '/auth/logout', {}, header)
    assert.equal((await auth('GET', '/auth/me', undefined, header)).status, 401)
    assert.equal((await createAuth({ file })('POST', '/auth/login', person)).status, 200)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('parallel registration creates one account', async () => {
  const auth = createAuth()
  const results = await Promise.all([auth('POST', '/auth/register', person), auth('POST', '/auth/register', person)])
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
})

test('Render API serves accounts to the BroJS origin', async () => {
  const server = createRenderApi({}, { configured: false }).listen(0)
  const base = `http://127.0.0.1:${server.address().port}/api/auth`
  const origin = { Origin: 'https://ift-1.brojs.ru' }
  try {
    const created = await fetch(base + '/register', {
      method: 'POST', headers: { ...origin, 'Content-Type': 'application/json' }, body: JSON.stringify(person),
    })
    assert.equal(created.status, 201)
    const { token } = await created.json()
    const me = await fetch(base + '/me', { headers: { ...origin, Authorization: 'Bearer ' + token } })
    assert.equal(me.status, 200)
  } finally { server.close() }
})
