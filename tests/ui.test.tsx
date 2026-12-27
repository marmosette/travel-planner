/** @jest-environment jsdom */
// React, приложение и testing-library загружаются заново для каждого теста: так хранилище Redux всегда чистое.
process.env.RTL_SKIP_AUTO_CLEANUP = 'true'
let act: any, cleanup: any, fireEvent: any, render: any, screen: any, waitFor: any

const { createService } = require('../stubs/api/service')
const { createAuth } = require('../stubs/api/auth')

let service: any
let auth: any
beforeEach(() => {
  jest.resetModules()
  ;({ act, cleanup, fireEvent, render, screen, waitFor } = require('@testing-library/react'))
  localStorage.clear()
  delete (window as any).__BROJS_CONFIG__
  service = createService({ AI_ENABLED: 'false', MIN_GENERATION_MS: 0 })
  auth = createAuth()
  global.fetch = jest.fn(async (url: string, init: any = {}) => {
    const route = url.replace(/^.*\/api/, '')
    const body = init.body ? JSON.parse(init.body) : undefined
    const { status, data } = route.startsWith('/auth/')
      ? await auth(init.method || 'GET', route, body, init.headers.Authorization)
      : await service(init.method || 'GET', route, body)
    return { status, ok: status < 300, json: async () => data }
  }) as any
})
afterEach(() => cleanup())

const open = (path: string) => {
  window.history.pushState({}, '', path)
  // Свежие модули дают чистое хранилище Redux для каждого теста.
  const App = require('../src/app').default
  return render(<App />)
}
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } })

test('register, open profile, log out and log in', async () => {
  open('/register')
  type(/Имя/, 'Фауст')
  type(/Почта/, 'f@example.com')
  type(/Пароль/, 'wertherwerther')
  fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }))
  expect(await screen.findByRole('heading', { name: 'Фауст' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))
  await screen.findByRole('heading', { name: 'Вход' })
  type(/Почта/, 'f@example.com')
  type(/Пароль/, 'wrong-password')
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }))
  expect((await screen.findByRole('alert')).textContent).toMatch('Неверная')
  type(/Пароль/, 'wertherwerther')
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }))
  expect(await screen.findByRole('heading', { name: 'Фауст' })).toBeTruthy()
})

test.each(['/register', '/login', '/account'])('with accounts switched off %s leads home and the menu has no sign-in', async (path) => {
  ;(window as any).__BROJS_CONFIG__ = { features: { travelplanner: { auth: { value: 'false' } } } }
  open(path)
  await waitFor(() => expect(window.location.pathname).toBe('/'))
  expect(screen.queryByText('Войти')).toBeNull()
})

test('guest is sent from profile to login', async () => {
  open('/account')
  expect(await screen.findByRole('heading', { name: 'Вход' })).toBeTruthy()
})

test('unknown address and missing trip show a fallback', async () => {
  open('/nowhere')
  expect(document.body.textContent).toMatch('404')
  cleanup()
  open('/trip/absent')
  await waitFor(() => expect(document.body.textContent).toMatch(/не найден/i))
})

test.each(['italy', 'japan', 'georgia'])('generated trip to %s renders, pages through days and can be deleted', async (country) => {
  const { data } = await service('POST', '/trips/generate', {
    country, startDate: '2030-05-05', endDate: '2030-05-12', budget: 250000, travelers: 2, interests: ['Природа'], pace: 'balanced',
  })
  expect(data.error).toBeUndefined()
  localStorage.setItem('atlas.trips.v1', JSON.stringify([data.trip]))
  open('/trip/' + data.trip.id)
  expect((await screen.findAllByText(data.trip.title, { exact: false })).length).toBeGreaterThan(0)
  for (const name of ['Следующий день', 'Предыдущий день', 'Распечатать маршрут', 'Скопировать ссылку']) {
    await act(async () => { screen.queryAllByLabelText(name).forEach(b => fireEvent.click(b)) })
  }
  for (const tab of screen.queryAllByRole('tab')) fireEvent.click(tab)
  for (const box of screen.queryAllByRole('checkbox')) fireEvent.click(box)
  cleanup()
  open('/trips')
  fireEvent.click(screen.getByLabelText('Удалить маршрут'))
  await waitFor(() => expect(screen.queryByLabelText('Удалить маршрут')).toBeNull())
})

test('planner form controls, date picker, country search, chat and menu respond', async () => {
  open('/')
  fireEvent.click(screen.getByLabelText('Добавить путешественника'))
  fireEvent.click(screen.getByLabelText('Убрать путешественника'))
  const budget = screen.getByLabelText('Бюджет поездки в рублях')
  fireEvent.focus(budget)
  fireEvent.change(budget, { target: { value: '200000' } })
  fireEvent.blur(budget)
  fireEvent.click(screen.getByLabelText('Выберите направление'))
  fireEvent.change(await screen.findByLabelText('Поиск направления'), { target: { value: 'Япо' } })
  fireEvent.keyDown(screen.getByLabelText('Поиск направления'), { key: 'Enter' })
  fireEvent.click(screen.getByLabelText('Выберите даты поездки'))
  fireEvent.click(await screen.findByLabelText('Следующий месяц'))
  fireEvent.click(screen.getByLabelText('Предыдущий месяц'))
  fireEvent.click(screen.getByLabelText('Открыть меню'))
  fireEvent.click(screen.getByLabelText('Закрыть меню'))
  fireEvent.click(screen.getByLabelText(/открыть чат/))
  const message = await screen.findByLabelText('Сообщение Атласу')
  fireEvent.change(message, { target: { value: 'Что посмотреть в Киото?' } })
  await act(async () => { fireEvent.keyDown(message, { key: 'Enter' }) })
  await waitFor(() => expect(document.body.textContent).toMatch('Атлас · Каталог'))
  fireEvent.click(screen.getByLabelText('Закрыть чат'))
}, 60000)

test('submitting the form builds a trip and opens it', async () => {
  open('/')
  fireEvent.change(screen.getByPlaceholderText(/без музеев/), { target: { value: 'поезд' } })
  await act(async () => { fireEvent.submit(document.querySelector('form')) })
  await waitFor(() => expect(window.location.pathname).toMatch('/trip/'), { timeout: 15000 })
})

test('an invalid draft is not sent', async () => {
  localStorage.setItem('atlas.draft.v1', JSON.stringify({
    country: 'italy', startDate: '2030-05-05', endDate: '2030-05-10', budget: 10, travelers: 2, interests: [], pace: 'calm',
  }))
  open('/')
  await act(async () => { fireEvent.submit(document.querySelector('form')) })
  expect((await screen.findAllByText(/Минимум/)).length).toBeGreaterThan(0)
  expect(window.location.pathname).toBe('/')
})

test('chat offers sign-in for AI and keeps the typed message on failure', async () => {
  const { api, ApiError } = require('../src/services/api')
  jest.spyOn(api, 'status').mockResolvedValue({ configured: false, accessRequired: true })
  jest.spyOn(api, 'chat').mockRejectedValueOnce(new ApiError('лимит', 429))
  open('/')
  fireEvent.click(screen.getByLabelText(/открыть чат/))
  const signIn = await screen.findByText('Войти, чтобы включить ИИ')
  const message = screen.getByLabelText('Сообщение Атласу')
  fireEvent.change(message, { target: { value: 'привет' } })
  await act(async () => { fireEvent.keyDown(message, { key: 'Enter' }) })
  expect(screen.getByText('лимит')).toBeTruthy()
  expect(message.value).toBe('привет')
  fireEvent.click(signIn)
  await waitFor(() => expect(window.location.pathname).toBe('/login'))
}, 60000)

test('cancelled deletion keeps the trip', async () => {
  const { data } = await service('POST', '/trips/generate', {
    country: 'italy', startDate: '2030-05-05', endDate: '2030-05-12', budget: 250000, travelers: 2, interests: [], pace: 'calm',
  })
  localStorage.setItem('atlas.trips.v1', JSON.stringify([data.trip]))
  window.confirm = () => false
  open('/trips')
  fireEvent.click(screen.getByLabelText('Удалить маршрут'))
  expect(screen.getByLabelText('Удалить маршрут')).toBeTruthy()
  window.confirm = () => true
})

test('a render crash shows the error boundary', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  const { ErrorBoundary } = require('../src/components/ErrorBoundary')
  const Broken = () => { throw Error('boom') }
  render(<ErrorBoundary><Broken /></ErrorBoundary>)
  expect(document.body.textContent.length).toBeGreaterThan(0)
  for (const button of document.querySelectorAll('button')) fireEvent.click(button)
  console.error.mockRestore()
})

test('guest trips move to the account on request and leave the browser on logout', async () => {
  const { data } = await service('POST', '/trips/generate', {
    country: 'italy', startDate: '2030-05-05', endDate: '2030-05-12', budget: 250000, travelers: 2, interests: [], pace: 'calm',
  })
  localStorage.setItem('atlas.trips.v1', JSON.stringify([data.trip]))
  open('/register')
  type(/Имя/, 'Фауст')
  type(/Почта/, 'trips@example.com')
  type(/Пароль/, 'wertherwerther')
  fireEvent.click(screen.getByText('Зарегистрироваться', { selector: 'button' }))
  await waitFor(() => expect(JSON.parse(localStorage.getItem('atlas.account-trips'))).toEqual([data.trip.id]))
  fireEvent.click(await screen.findByText('Выйти'))
  await waitFor(() => expect(JSON.parse(localStorage.getItem('atlas.trips.v1'))).toEqual([]))
})

test('photo covers the illustration, credits the author, and the photos toggle turns it off', async () => {
  const photo = { url: 'https://images.unsplash.com/a', author: 'Anna', authorUrl: 'https://unsplash.com/@anna', sourceUrl: 'https://unsplash.com/' }
  for (const enabled of [true, false]) {
    jest.resetModules()
    ;({ cleanup, fireEvent, render, screen, waitFor } = require('@testing-library/react'))
    localStorage.clear()
    ;(window as any).__BROJS_CONFIG__ = { features: { travelplanner: { photos: { value: String(enabled) } } } }
    const { api } = require('../src/services/api')
    const load = jest.spyOn(api, 'photo').mockResolvedValue({ photo })
    const openWindow = jest.spyOn(window, 'open').mockReturnValue(null)
    const { DestinationPhoto } = require('../src/components/art/DestinationPhoto')
    render(<DestinationPhoto country="georgia" />)
    if (enabled) {
      await waitFor(() => expect(document.querySelector('img')).toBeTruthy())
      fireEvent.load(document.querySelector('img'))
      fireEvent.click(screen.getByText('Anna'))
      fireEvent.keyDown(screen.getByText('Unsplash'), { key: 'Enter' })
      expect(openWindow).toHaveBeenCalledTimes(2)
      fireEvent.error(document.querySelector('img'))
      expect(document.querySelector('img')).toBeNull()
    } else {
      expect(load).not.toHaveBeenCalled()
    }
    expect(document.querySelector('svg')).toBeTruthy()
    openWindow.mockRestore()
    cleanup()
  }
})
