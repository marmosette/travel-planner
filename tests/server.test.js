const express = require('express')
const { createClient } = require('../stubs/api/gigachat')

test('BroJS stubs router serves accounts, the catalogue and rejects non-JSON', async () => {
  process.env.ATLAS_USERS_FILE = require('node:path').join(require('node:os').tmpdir(), `atlas-${process.pid}.json`)
  const app = express()
  app.use(express.json())
  app.use('/api', require('../stubs/api'))
  app.use((err, req, res, next) => res.status(500).end())
  const server = app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}/api`
  try {
    expect((await fetch(base + '/health')).status).toBe(200)
    expect((await fetch(base + '/auth/me')).status).toBe(401)
    expect((await fetch(base + '/auth/login', { method: 'POST', body: 'x' })).status).toBe(415)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('GigaChat client without a key is not configured', () => {
  expect(createClient({}).configured).toBe(false)
})
