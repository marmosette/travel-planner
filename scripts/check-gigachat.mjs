import './local-ca.mjs'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import client from '../stubs/api/gigachat.js'

const file = new URL('../.env', import.meta.url)
if (existsSync(file)) process.loadEnvFile(fileURLToPath(file))

// Print only the stage, HTTP status and known public model IDs. Never log credentials or response bodies.
async function check(url, options) {
  const chat = url === 'https://api.giga.chat/v1/chat/completions'
  const response = await fetch(url, options)
  console.log(chat ? 'Chat HTTP' : 'OAuth HTTP', response.status)
  if (chat && response.status === 404) {
    try {
      const models = await fetch('https://api.giga.chat/v1/models', {
        headers: { Accept: 'application/json', Authorization: options.headers.Authorization },
        signal: options.signal, redirect: 'error',
      })
      console.log('Models HTTP', models.status)
      if (models.ok) {
        const { data } = await models.json()
        const ids = data.map(m => m.id).filter(id => /^GigaChat[\w.-]{0,60}$/i.test(id))
        if (ids.length) console.log('Доступные модели GigaChat —', ids.join(', '))
      }
    } catch { console.warn('Список моделей недоступен.') }
  }
  return response
}

const giga = client.createClient(process.env, check)
if (!giga.configured) {
  console.error('Ключ GigaChat не задан. Проверьте GIGACHAT_CREDENTIALS в .env.')
  process.exitCode = 1
} else {
  try {
    await giga.complete({ messages: [{ role: 'user', content: 'Ответь одним словом: Привет' }], max_tokens: 32, function_call: 'none' })
    console.log('GigaChat ответил. Подключение работает.')
  } catch (e) {
    console.error(client.failureReason(e))
    process.exitCode = 1
  }
}
