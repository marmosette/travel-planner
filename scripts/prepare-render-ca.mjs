// Download only the official CA files at build time. Never send credentials here.
import { mkdir, writeFile } from 'node:fs/promises'
import { prepareBundle } from '../connect-sber.mjs'

const folder = new URL('../.atlas-ca-render/', import.meta.url)
async function certificate(kind) {
  const url = 'https://gu-st.ru/content/lending/russian_trusted_' + kind + '_ca_pem.crt'
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error('Certificate download failed')
  return Buffer.from(await response.arrayBuffer())
}
const [root, issuer] = await Promise.all(['root', 'sub'].map(k => certificate(k).catch(() => null)))
let bundle = ''
try {
  bundle = prepareBundle(root)
  if (issuer) bundle = prepareBundle(root, issuer)
} catch {
  console.warn('Не удалось получить полную цепочку Минцифры. Проверка TLS остаётся включённой.')
}
await mkdir(folder, { recursive: true })
await writeFile(new URL('certificates.pem', folder), bundle)
