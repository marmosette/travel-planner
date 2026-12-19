import { existsSync, readFileSync } from 'node:fs'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { createRenderApi } from './render-api.mjs'

if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error('Включите проверку TLS.')
const ca = new URL('../.atlas-ca-render/certificates.pem', import.meta.url)
if (existsSync(ca)) {
  const pem = readFileSync(ca, 'utf8')
  const certificates = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
  if (certificates) setDefaultCACertificates([...getCACertificates('default'), ...certificates])
}
const app = createRenderApi(process.env)
const server = app.listen(Number(process.env.PORT || 10000), '0.0.0.0', () => {
  console.log('Atlas API listening on port', server.address().port)
})
process.once('SIGTERM', () => server.close())
