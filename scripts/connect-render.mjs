import { createInterface } from 'node:readline/promises'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const origin = 'https://ift-1.brojs.ru'
const path = new URL('../src/services/render.json', import.meta.url)
export async function verifyAddress(value, send = fetch) {
  const url = value.trim().replace(/\/(api\/?)?$/, '').toLowerCase()
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(url)) {
    throw Error('Нужна публичная HTTPS-ссылка на сервис Render без дополнительных параметров.')
  }
  const probe = async (endpoint, method = 'GET') => {
    const res = await send(url + '/api/' + endpoint, {
      method, redirect: 'error', signal: AbortSignal.timeout(100_000),
      headers: {
        Origin: origin,
        ...(method === 'OPTIONS' ? { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } : {}),
      },
    })
    if (!res.ok) throw Error('Ответ сервера HTTP ' + res.status + '. Проверь статус Live в Render.')
    if (res.headers.get('access-control-allow-origin') !== origin) throw Error('Сервер не разрешает запросы с сайта преподавателя.')
    if (method === 'OPTIONS') {
      const allow = (key, value) => (res.headers.get('access-control-allow-' + key) || '').toLowerCase().split(/,\s*/).includes(value)
      if (!allow('methods','post') || !allow('headers','authorization') || !allow('headers','content-type')) throw Error('Сервер не разрешил отправку сообщения.')
      return
    }
    return res.json().catch(() => null)
  }
  const health = await probe('health')
  if (health?.ok !== true || health.service !== 'travelplanner' || health.apiVersion !== 2) throw Error('Адрес не ведёт на API Атласа. Дождись запуска своего сервера.')
  await probe('assistant/chat', 'OPTIONS')
  const status = await probe('assistant/status')
  if (typeof status?.configured !== 'boolean' || status.provider !== 'GigaChat') throw Error('Чат недоступен.')
  if (!health.aiConfigured || !status.accessRequired) throw Error('В Render проверь GIGACHAT_CREDENTIALS и ATLAS_DEMO_CODE.')
  return url
}

async function main() {
  let value = process.argv[2]
  if (!value) {
    const rl = createInterface({input: process.stdin, output: process.stdout})
    try { value = await rl.question('Вставь публичный адрес своего сервера https://…onrender.com и нажми Enter. Ключ сюда не вводи.\n> ') }
    finally { rl.close() }
  }
  console.log('Проверяю API. Первый запуск Render может занять около минуты.')
  const url = await verifyAddress(value)
  await writeFile(path, JSON.stringify({url}, null, 2) + '\n')
  console.log('Сервер Атласа доступен. Публичный адрес записан в src/services/render.json.')
  console.log('Ответ самой модели проверь после входа в чат на сайте.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof TypeError ? 'Нет связи с Render. Проверь адрес и статус сервера.' : error.message)
    process.exitCode = 1
  })
}
