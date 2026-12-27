/** @jest-environment jsdom */
const { validateDraft, getInitialDraft } = require('../src/utils/validation')
const format = require('../src/utils/format')
const storage = require('../src/services/storage')
const { isEnabled } = require('../src/services/features')
const { getApiBaseUrl } = require('../src/services/apiBaseUrl')
const { store } = require('../src/store')
const { plannerActions: planner } = require('../src/store/plannerSlice')
const { tripsActions: trips } = require('../src/store/tripsSlice')
const { generateTrip, generationActions } = require('../src/store/generationSlice')
const { api, ApiError } = require('../src/services/api')

const future = { country: 'italy', startDate: '2030-05-05', endDate: '2030-05-10', budget: 180000, travelers: 2, interests: [], pace: 'balanced', notes: '' }
const trip = id => ({ id, title: 'T', days: [], budget: {}, country: {} })
const answer = (status, body) => ({ status, ok: status < 300, json: async () => body })

beforeEach(() => { localStorage.clear(); delete window.__BROJS_CONFIG__ })

test('validation reports each wrong field', () => {
  expect(validateDraft(future)).toEqual({})
  expect(Object.keys(validateDraft({ country: '', startDate: '', endDate: '', budget: NaN, travelers: 0 })).sort())
    .toEqual(['budget', 'country', 'endDate', 'startDate', 'travelers'])
  expect(validateDraft({ ...future, startDate: '2000-01-01' }).startDate).toMatch('прошла')
  expect(validateDraft({ ...future, endDate: future.startDate }).endDate).toMatch('позже')
  expect(validateDraft({ ...future, endDate: '2030-07-05' }).endDate).toMatch('Максимум')
  expect(validateDraft({ ...future, budget: 9e6 }).budget).toMatch('максимум')
  expect(validateDraft({ ...future, travelers: 9 }).travelers).toBeDefined()
})

test('stored draft is restored, repaired or ignored', () => {
  const put = value => localStorage.setItem('atlas.draft.v1', value)
  const fallback = getInitialDraft()
  for (const bad of ['{', '{}', JSON.stringify({ ...future, startDate: 'x' })]) {
    put(bad)
    expect(getInitialDraft()).toEqual(fallback)
  }
  put(JSON.stringify(future))
  expect(getInitialDraft().startDate).toBe(future.startDate)
  put(JSON.stringify({ ...future, startDate: '2000-01-01' }))
  expect(getInitialDraft().startDate > format.toLocalIso(new Date())).toBe(true)
})

test('storage survives corrupt and unavailable localStorage', () => {
  expect(storage.loadTrips()).toEqual([])
  expect(storage.loadDraft()).toBeNull()
  for (const bad of ['{', '{}', '[null,1]']) {
    localStorage.setItem('atlas.trips.v1', bad)
    expect(storage.loadTrips()).toEqual([])
  }
  for (const bad of ['{', 'null', '{"country":"x"}']) {
    localStorage.setItem('atlas.draft.v1', bad)
    expect(storage.loadDraft()).toBeNull()
  }
  storage.saveDraft(future)
  expect(storage.loadDraft()).toEqual(future)
  storage.saveTrips([trip('a')])
  expect(storage.loadTrips()).toHaveLength(1)
  const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('full') })
  expect(() => { storage.saveDraft(future); storage.saveTrips([]) }).not.toThrow()
  spy.mockRestore()
})

test('feature toggle is off only for the string false', () => {
  const set = value => { window.__BROJS_CONFIG__ = { features: { travelplanner: { 'gigachat': { value } } } } }
  expect(isEnabled('gigachat')).toBe(true)
  set('false')
  expect(isEnabled('gigachat')).toBe(false)
  set('true')
  expect(isEnabled('gigachat')).toBe(true)
})

test('API address depends on the host', () => {
  expect(getApiBaseUrl('localhost', '/x')).toBe('/api')
  expect(getApiBaseUrl('example.com', '/x/')).toBe('/x')
  expect(getApiBaseUrl('example.com')).toBe('/api')
  expect(getApiBaseUrl('ift-1.brojs.ru')).toMatch('onrender.com/api')
})

test('store keeps planner choices and saved trips', () => {
  jest.useFakeTimers()
  store.dispatch(planner.updateDraft(future))
  store.dispatch(planner.setCountry('japan'))
  store.dispatch(planner.setDates({ startDate: '2030-06-01', endDate: '2030-06-05' }))
  store.dispatch(planner.setBudget(50000))
  store.dispatch(planner.setTravelers(3))
  store.dispatch(planner.setPace('calm'))
  for (const i of ['a', 'b', 'c', 'd', 'e', 'f']) store.dispatch(planner.toggleInterest(i))
  store.dispatch(planner.toggleInterest('a'))
  store.dispatch(planner.setNotes('x'.repeat(600)))
  expect(store.getState().planner.draft.interests).toEqual(['b', 'c', 'd', 'e'])
  expect(store.getState().planner.draft.notes).toHaveLength(500)
  jest.runAllTimers()
  expect(storage.loadDraft().country).toBe('japan')
  store.dispatch(trips.upsertTrip(trip('1')))
  localStorage.setItem('atlas.checklist.1', '[]')
  store.dispatch(trips.removeTrip('1'))
  expect(localStorage.getItem('atlas.checklist.1')).toBeNull()
  store.dispatch(trips.upsertTrip(trip('2')))
  store.dispatch(trips.clearTrips())
  store.dispatch(planner.resetDraft())
  expect(store.getState().trips.items).toEqual([])
  jest.useRealTimers()
})

test('generation reports validation, API and unknown errors', async () => {
  await store.dispatch(generateTrip({ ...future, country: '' }))
  expect(store.getState().generation.error).toBe('Выберите направление')
  await store.dispatch(generateTrip())
  const spy = jest.spyOn(api, 'generateTrip')
  spy.mockRejectedValueOnce(new ApiError('нет'))
  await store.dispatch(generateTrip(future))
  expect(store.getState().generation.error).toBe('нет')
  spy.mockRejectedValueOnce(Error('x'))
  await store.dispatch(generateTrip(future))
  expect(store.getState().generation.error).toMatch('Не удалось')
  spy.mockResolvedValueOnce({ trip: trip('9') })
  await store.dispatch(generateTrip(future))
  expect(store.getState().generation.lastTripId).toBe('9')
  store.dispatch(generationActions.resetGeneration())
  expect(store.getState().generation.status).toBe('idle')
  spy.mockRestore()
})

test('API client turns failures into readable errors', async () => {
  global.fetch = jest.fn()
  fetch.mockResolvedValueOnce(answer(200, null))
  await expect(api.getCountries()).rejects.toMatchObject({ status: 502 })
  fetch.mockResolvedValueOnce({ status: 200, ok: true, json: async () => { throw Error('html') } })
  await expect(api.getTrip('a b')).rejects.toMatchObject({ status: 502 })
  fetch.mockResolvedValueOnce(answer(500, {}))
  await expect(api.getCountries()).rejects.toThrow('Не удалось выполнить запрос')
  fetch.mockRejectedValueOnce(new DOMException('x', 'AbortError'))
  await expect(api.getCountries()).rejects.toMatchObject({ status: 408 })
  fetch.mockRejectedValueOnce(Error('net'))
  await expect(api.getCountries()).rejects.toMatchObject({ status: 503 })
  await expect(api.unlock('short')).rejects.toMatchObject({ status: 400 })
  await expect(api.me()).resolves.toBeNull()
  localStorage.setItem('atlas.auth', 'stale')
  fetch.mockResolvedValueOnce(answer(401, { error: 'нет' }))
  await expect(api.me()).rejects.toThrow()
  expect(localStorage.getItem('atlas.auth')).toBeNull()
  fetch.mockRejectedValueOnce(Error('offline'))
  await expect(api.logout()).resolves.toBeUndefined()
})

test('feature toggle is read from the fire.app virtual module', () => {
  const set = flag => {
    window.System = { get: () => ({ getFeatures: () => ({ 'auth': flag }) }) }
  }
  for (const off of [{ value: 'false' }, 'false', false]) {
    set(off)
    expect(isEnabled('auth')).toBe(false)
  }
  set({ value: 'true' })
  expect(isEnabled('auth')).toBe(true)
  delete window.System
})
