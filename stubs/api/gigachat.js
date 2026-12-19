// Shared by the Node server and the private Worker. Never pass env to the browser.
const tokenUrl = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth'
const chatUrl = 'https://api.giga.chat/v1/chat/completions'

const createClient = (env, send = globalThis.fetch) => {
  const key = (env.GIGACHAT_CREDENTIALS || env.GIGACHAT_AUTH_KEY || '').trim().replace(/^Basic\s+/i, '')
  const configured = Boolean(key) && env.AI_ENABLED !== 'false'
  const model = env.GIGACHAT_MODEL || 'GigaChat'
  const timeout = Math.max(2000, Math.min(65000, Number(env.GIGACHAT_TIMEOUT_MS) || 40000))
  let cache

  async function post(url, authorization, body, signal, oauth = false) {
    const response = await send(url, {
      method: 'POST', redirect: 'error', signal, body,
      headers: {
        Accept: 'application/json', Authorization: authorization,
        'Content-Type': oauth ? 'application/x-www-form-urlencoded' : 'application/json',
        ...(oauth ? { RqUID: crypto.randomUUID() } : {}),
      },
    })
    if (!response.ok) {
      const error = new Error('Ошибка сервиса GigaChat')
      error.status = response.status
      throw error
    }
    return response.json()
  }

  async function token(signal) {
    if (cache && cache.until > Date.now() + 60000) return cache.access
    const form = new URLSearchParams({ scope: env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS' })
    const { access_token, expires_at } = await post(tokenUrl, 'Basic ' + key, form.toString(), signal, true)
    if (!access_token) throw new Error('Нет токена')
    const end = Number(expires_at)
    cache = { access: access_token, until: end ? (end < 1e12 ? end * 1000 : end) : Date.now() + 1500000 }
    return cache.access
  }

  async function complete(options, deadline = Date.now() + timeout) {
    if (!configured) throw new Error('Ключ не указан')
    const ms = Math.min(timeout, deadline - Date.now())
    if (ms < 100) throw new Error('Таймаут')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ms)
    try {
      const payload = JSON.stringify({ model, temperature: 0.35, max_tokens: 1300, ...options })
      for (let attempt = 0; attempt < 2; attempt++) {
        const access = await token(controller.signal)
        try {
          const result = await post(chatUrl, 'Bearer ' + access, payload, controller.signal)
          const message = result.choices?.[0]?.message
          if (!message || (!message.function_call && !message.content?.trim())) throw new Error('Пустой ответ')
          return message
        } catch (e) {
          if (attempt || e.status !== 401) throw e
          cache = undefined
        }
      }
    } finally {
      clearTimeout(timer)
    }
  }
  return { configured, model, complete }
}

function failureReason(error) {
  if ([401, 403].includes(error.status)) return 'GigaChat отклонил ключ или доступ к модели.'
  if (error.status === 404) return 'GigaChat не нашёл модель или адрес запроса. Проверьте GIGACHAT_MODEL в .env.'
  if (error.status === 402) return 'Проверьте, остались ли токены выбранной модели в GigaChat.'
  if (error.status === 429) return 'Достигнут лимит запросов GigaChat.'
  if (/CERT|ISSUER|SELF_SIGNED/i.test(error.cause?.code || '')) return 'Серверу нужен доверенный сертификат для доступа к GigaChat.'
  if (error.name === 'AbortError') return 'GigaChat не успел ответить.'
  return 'Не удалось получить ответ GigaChat.'
}

module.exports = { createClient, failureReason }
