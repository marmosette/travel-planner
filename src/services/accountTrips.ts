// Какие поездки в этом браузере принадлежат учётной записи: при выходе они убираются.
const KEY = 'atlas.account-trips'

export const accountTrips = (): string[] => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(value) ? value : []
  } catch { return [] }
}

export const setAccountTrips = (ids: string[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(ids)) } catch { /* Хранилище недоступно. */ }
}

export const rememberAccountTrip = (id: string) => setAccountTrips([...new Set([...accountTrips(), id])])
