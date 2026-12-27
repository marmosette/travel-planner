import type { AssistantReply, ChatMessage, CountriesResponse, GenerateResponse, Trip, TripRequest } from '../types'
import { getApiBaseUrl } from './apiBaseUrl'

const config = typeof window === 'undefined' ? undefined : (window as Window & { __BROJS_CONFIG__?: { config?: Record<string, string> } }).__BROJS_CONFIG__
const API_BASE = getApiBaseUrl(typeof window === 'undefined' ? '' : window.location.hostname, config?.config?.['travelplanner.api'])
const render = /^https:\/\/[a-z0-9-]+\.onrender\.com\/api$/.test(API_BASE)
// Keep only a short-lived access token, in memory. Refreshing the tab logs out.
let session = ''

const TOKEN_KEY = 'atlas.auth'
const readToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}
const writeToken = (token: string) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch { /* Хранилище недоступно. */ }
}

export interface User {
  id: string
  name: string
  email: string
}

export interface AssistantStatus {
  configured: boolean
  accessRequired?: boolean
  session?: boolean
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status = 500) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const request = async <T>(path: string, init?: RequestInit, timeoutMs = 90_000): Promise<T> => {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const account = path.startsWith('/auth/')
  const current = session
  const bearer = account ? readToken() : render && path !== '/assistant/session' ? current : ''
  try {
    const response = await fetch(API_BASE + path, {
      ...init,
      signal: controller.signal,
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      },
    })
    if (response.status === 401) {
      if ((path === '/auth/me' || path.startsWith('/auth/trips')) && readToken() === bearer) writeToken('')
      else if (!account && session === current) session = ''
    }
    const payload = await response.json().catch(() => null)
    if (!payload || typeof payload !== 'object') {
      throw new ApiError(render ? 'Сервер запускается. Попробуй ещё раз через минуту.' : 'Сайт не получил ответ от API. Проверь адрес сервера.', 502)
    }
    if (!response.ok) throw new ApiError(payload.error || 'Не удалось выполнить запрос', response.status)
    return payload as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('Ответ занял слишком много времени. Попробуйте ещё раз.', 408)
    }
    throw new ApiError('Сервер недоступен. Проверьте соединение и попробуйте снова.', 503)
  } finally {
    window.clearTimeout(timer)
  }
}

const signIn = async (path: string, body: object) => {
  const result = await request<{ token: string; user: User }>(path, { method: 'POST', body: JSON.stringify(body) })
  writeToken(result.token)
  return result.user
}

export const api = {
  signedIn: () => Boolean(readToken()),
  listTrips: () => request<{ trips: Trip[] }>('/auth/trips'),
  saveTrip: (trip: Trip) => request('/auth/trips', { method: 'POST', body: JSON.stringify({ trip }) }),
  deleteTrip: (id: string) => request('/auth/trips/delete', { method: 'POST', body: JSON.stringify({ id }) }),
  register: (name: string, email: string, password: string) => signIn('/auth/register', { name, email, password }),
  login: (email: string, password: string) => signIn('/auth/login', { email, password }),
  me: async () => (readToken() ? (await request<{ user: User }>('/auth/me')).user : null),
  logout: async () => {
    // Локальный выход происходит даже при недоступном сервере.
    try { await request('/auth/logout', { method: 'POST', body: '{}' }, 10_000) }
    catch { /* Сессия на сервере истечёт сама. */ }
    finally { writeToken('') }
  },
  status: async (): Promise<AssistantStatus> => {
    const load = () => request<AssistantStatus>('/assistant/status', undefined, render ? 85_000 : 10000)
    try { return await load() }
    catch (error) {
      if (render && error instanceof ApiError && error.status === 401) return load()
      throw error
    }
  },
  unlock: async (code: string) => {
    if (!render || !/^[\x21-\x7e]{16,64}$/.test(code)) throw new ApiError('Введи отдельный код демонстрации из Render.', 400)
    const result = await request<{token: string}>('/assistant/session', {
      method: 'POST', body: JSON.stringify({code}),
    })
    if (!/^[a-f0-9]{64}$/.test(result.token)) throw new ApiError('Сервер не подтвердил доступ.')
    session = result.token
  },
  lock: () => { session = '' },
  chat: (messages: ChatMessage[]) => request<AssistantReply>('/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({messages: messages.slice(-16).map(({role,content}) => ({role,content:content.slice(0,4000)}))}),
  }, render ? 165000 : 95000),
  getCountries: () => request<CountriesResponse>('/countries', undefined, 15_000),
  generateTrip: (body: TripRequest) =>
    request<GenerateResponse>(
      '/trips/generate',
      { method: 'POST', body: JSON.stringify(body) },
      render ? 165000 : 95_000
    ),
  getTrip: (id: string) => request<{ trip: Trip }>('/trips/' + encodeURIComponent(id), undefined, 15_000),
}
