type Flags = Record<string, unknown>
type Brojs = Window & {
  __BROJS_CONFIG__?: { features?: Record<string, Flags | undefined> }
  System?: { get?: (id: string) => { getFeatures?: (pkg: string) => Flags | undefined } | undefined }
}

const readFlags = (): Flags | undefined => {
  if (typeof window === 'undefined') return undefined
  const host = window as Brojs
  // prom-server кладёт настройки в window, а загрузчик стенда (fire.app) только в виртуальный модуль SystemJS.
  return host.__BROJS_CONFIG__?.features?.travelplanner
    ?? host.System?.get?.('https://brojs.ru/virtual-module.js')?.getFeatures?.('travelplanner')
}

// Если тогл не задан, функция включена.
export const isEnabled = (name: 'gigachat' | 'auth' | 'photos') => {
  const flag = readFlags()?.[name]
  const value = typeof flag === 'object' && flag !== null ? (flag as { value?: unknown }).value : flag
  return String(value).trim().toLowerCase() !== 'false'
}
