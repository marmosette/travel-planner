import { useEffect } from 'react'
import { useStore } from 'react-redux'

import { accountTrips, setAccountTrips } from '../services/accountTrips'
import { api, type User } from '../services/api'
import { isEnabled } from '../services/features'
import type { RootState } from '../store'
import { tripsActions } from '../store/tripsSlice'
import type { Trip } from '../types'

export const useAccountTrips = (user: User | null, loading: boolean) => {
  const store = useStore<RootState>()
  const userId = user?.id

  useEffect(() => {
    // При выключенных учётных записях поездки в браузере не трогаем.
    if (loading || !isEnabled('auth')) return
    const local = () => store.getState().trips.items

    if (!userId) {
      // Токена нет: вышли или сеанс истёк. Чужие поездки в браузере не оставляем.
      const owned = accountTrips()
      if (!api.signedIn() && owned.length) {
        store.dispatch(tripsActions.replaceTrips(local().filter(t => !owned.includes(t.id))))
        setAccountTrips([])
      }
      return
    }

    let active = true
    const load = async () => {
      const { trips } = await api.listTrips()
      if (!active) return
      const saved = new Set(trips.map(t => t.id))
      const owned = accountTrips()
      const guest = local().filter(t => !saved.has(t.id) && !owned.includes(t.id))
      const uploaded: Trip[] = []
      if (guest.length && window.confirm(`Сохранить в аккаунт поездки из этого браузера (${guest.length})?`)) {
        for (const trip of [...guest].reverse()) {
          await api.saveTrip(trip)
          uploaded.unshift(trip)
        }
      }
      if (!active) return
      const account = [...uploaded, ...trips]
      // Поездки, удалённые на другом устройстве (были в аккаунте, но их там больше нет), убираются.
      const rest = local().filter(t => !owned.includes(t.id) && !account.some(a => a.id === t.id))
      setAccountTrips(account.map(t => t.id))
      store.dispatch(tripsActions.replaceTrips([...account, ...rest]))
    }
    load().catch(() => { /* Нет связи с сервером: показываем то, что есть в браузере. */ })
    return () => { active = false }
  }, [userId, loading, store])
}
