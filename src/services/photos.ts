import { api, type Photo } from './api'

const KEY = 'atlas.photos.v1'
const DAY = 24 * 60 * 60 * 1000
type Cache = Record<string, { photo: Photo; expires: number }>
const pending = new Map<string, Promise<Photo | null>>()

const read = (): Cache => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} }
}

// Найденное фото живёт в браузере сутки. Отсутствие фото не запоминается надолго.
export const findPhoto = (country: string, city?: string): Promise<Photo | null> => {
  const id = city ? `${country}/${city}` : country
  const hit = read()[id]
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.photo)
  let request = pending.get(id)
  if (!request) {
    request = api.photo(country, city).then(({ photo }) => {
      if (photo) {
        try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: { photo, expires: Date.now() + DAY } })) }
        catch { /* Хранилище недоступно. */ }
      }
      return photo
    }).catch(() => null).finally(() => pending.delete(id))
    pending.set(id, request)
  }
  return request
}
