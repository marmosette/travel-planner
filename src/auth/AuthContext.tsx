import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'

import { useAccountTrips } from './useAccountTrips'
import { api, type User } from '../services/api'

interface Auth {
  user: User | null
  loading: boolean
  register: (name: string, email: string, password: string) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<Auth | null>(null)

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api.me()
      // Не затираем пользователя, который успел войти, пока шла проверка.
      .then(found => { if (active && found) setUser(current => current ?? found) })
      .catch(() => { /* Без сессии приложение работает как гостевое. */ })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useAccountTrips(user, loading)

  const value: Auth = {
    user,
    loading,
    register: async (name, email, password) => setUser(await api.register(name, email, password)),
    login: async (email, password) => setUser(await api.login(email, password)),
    logout: async () => {
      await api.logout()
      setUser(null)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth вызван вне AuthProvider')
  return value
}
