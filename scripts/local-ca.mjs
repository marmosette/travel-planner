// Node reads NODE_EXTRA_CA_CERTS at startup. Scope a user-provided certificate to this process tree.
import { existsSync, readFileSync } from 'node:fs'
import { X509Certificate } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const certificate = fileURLToPath(new URL('../sber.crt', import.meta.url))
if (!process.env.NODE_EXTRA_CA_CERTS && existsSync(certificate)) {
  try {
    const pem = readFileSync(certificate, 'utf8').trim()
    const ca = new X509Certificate(pem)
    if (!ca.ca || !ca.verify(ca.publicKey) || !/CN=Russian Trusted Root CA(\n|$)/i.test(ca.subject) ||
        !/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(pem)) {
      throw new Error('Unsupported CA')
    }
    const result = spawnSync(process.execPath, process.argv.slice(1), {
      stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: certificate },
    })
    if (result.error) throw result.error
    process.exit(result.status ?? 1)
  } catch {
    console.warn('Не удалось подключить sber.crt. Используются обычные доверенные сертификаты Node.js.')
  }
}
