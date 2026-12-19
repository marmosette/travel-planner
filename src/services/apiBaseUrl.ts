import production from './render.json'

export function getApiBaseUrl(hostname: string, configured?: string) {
  if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname)) return '/api'
  if (hostname === 'ift-1.brojs.ru') {
    // The address is public. Credentials are only read by the Render service.
    const url = production.url.trim().replace(/\/+$/, '')
    if (/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(url)) return url + '/api'
  }
  return (configured || '/api').replace(/\/+$/, '')
}
