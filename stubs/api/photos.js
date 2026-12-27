const { COUNTRIES } = require('./catalog')

const DAY = 24 * 60 * 60 * 1000
const RETRY = 10 * 60 * 1000
const UTM = '?utm_source=atlas_travelplanner&utm_medium=referral'
const countries = Array.isArray(COUNTRIES) ? COUNTRIES : Object.values(COUNTRIES)

// Запрос строится только по каталогу: посторонние слова не тратят лимит Unsplash.
function searchQuery(countryId, cityId) {
  const country = countries.find(c => c.id === countryId)
  if (!country) return ''
  const words = value => value.replace(/[-_]+/g, ' ')
  if (!cityId) return words(country.id) + ' landscape'
  const city = country.cities.find(c => c.id === cityId)
  return city ? `${words(city.id)} ${words(country.id)}` : ''
}

function createPhotos({ key, request = (...args) => fetch(...args), now = Date.now } = {}) {
  const cache = new Map()
  let pausedUntil = 0

  async function load(query) {
    const url = 'https://api.unsplash.com/search/photos?per_page=1&orientation=landscape&content_filter=high&query='
      + encodeURIComponent(query)
    const response = await request(url, {
      headers: { Authorization: 'Client-ID ' + key, 'Accept-Version': 'v1' },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Object.assign(Error('Unsplash'), { status: response.status })
    const photo = (await response.json()).results?.[0]
    if (!photo) return null
    return {
      // Unsplash требует показывать картинки по их адресам и называть автора.
      url: photo.urls.regular,
      author: photo.user.name,
      authorUrl: photo.user.links.html + UTM,
      sourceUrl: 'https://unsplash.com/' + UTM,
    }
  }

  return async function find(countryId, cityId) {
    const query = searchQuery(countryId, cityId)
    if (!query) return { status: 404, data: { error: 'Нет такого направления.' } }
    const answer = photo => ({ status: 200, data: { photo } })
    if (!key) return answer(null)
    const hit = cache.get(query)
    if (hit && hit.expires > now()) return answer(await hit.photo)
    if (pausedUntil > now()) return answer(null)
    const entry = { expires: now() + DAY }
    entry.photo = load(query).catch(error => {
      // Лимит или неверный ключ: не долбить Unsplash. Остальные сбои повторим позже.
      if ([401, 403, 429].includes(error.status)) pausedUntil = now() + RETRY
      entry.expires = now() + RETRY
      return null
    })
    cache.set(query, entry)
    return answer(await entry.photo)
  }
}

module.exports = { createPhotos }
