import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit'

import { generationReducer } from './generationSlice'
import { plannerReducer } from './plannerSlice'
import { tripsActions, tripsReducer } from './tripsSlice'
import { api } from '../services/api'
import { rememberAccountTrip } from '../services/accountTrips'
import { saveDraft, saveTrips } from '../services/storage'

const sync = createListenerMiddleware()
sync.startListening({
  actionCreator: tripsActions.upsertTrip,
  effect: async ({ payload }) => {
    if (!api.signedIn()) return
    try {
      await api.saveTrip(payload)
      rememberAccountTrip(payload.id)
    } catch { /* Поездка остаётся в браузере и будет предложена при следующем входе. */ }
  },
})
sync.startListening({
  actionCreator: tripsActions.removeTrip,
  effect: async ({ payload }) => {
    if (!api.signedIn()) return
    try { await api.deleteTrip(payload) }
    catch { /* Поездка вернётся из аккаунта при следующем входе. */ }
  },
})

export const store = configureStore({
  reducer: {
    planner: plannerReducer,
    trips: tripsReducer,
    generation: generationReducer,
  },
  middleware: (defaults) => defaults().prepend(sync.middleware),
})

let saveTimer: number | undefined
let previousTrips = store.getState().trips.items
let previousDraft = store.getState().planner.draft

store.subscribe(() => {
  const state = store.getState()
  const tripsChanged = state.trips.items !== previousTrips
  const draftChanged = state.planner.draft !== previousDraft
  if (!tripsChanged && !draftChanged) return

  if (tripsChanged) {
    saveTrips(state.trips.items)
    for (const trip of previousTrips) {
      if (!state.trips.items.some(t => t.id === trip.id)) {
        try { localStorage.removeItem('atlas.checklist.' + trip.id) } catch { /* Хранилище недоступно. */ }
      }
    }
  }
  previousTrips = state.trips.items
  previousDraft = state.planner.draft

  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    saveDraft(store.getState().planner.draft)
  }, 350)
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch
