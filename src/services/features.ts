type Brojs = { features?: Record<string, Record<string, { value?: string | boolean } | undefined> | undefined> }

// Без настроек (Vite, Render) функция считается включённой.
export const isEnabled = (name: 'trip.gigachat.enabled' | 'auth.registration.enabled') => {
  if (typeof window === 'undefined') return true
  const brojs = (window as Window & { __BROJS_CONFIG__?: Brojs }).__BROJS_CONFIG__
  return String(brojs?.features?.travelplanner?.[name]?.value) !== 'false'
}
