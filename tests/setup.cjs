const { TextEncoder, TextDecoder } = require('node:util')
Object.assign(globalThis, { TextEncoder, TextDecoder })

if (typeof window !== 'undefined') {
  window.matchMedia = () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  })
  window.scrollTo = () => {}
  window.print = () => {}
  window.confirm = () => true
  window.requestAnimationFrame = (run) => setTimeout(run, 0)
  window.HTMLElement.prototype.scrollIntoView = () => {}
  window.HTMLElement.prototype.scrollTo = () => {}
  const Observer = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  window.IntersectionObserver = globalThis.IntersectionObserver = Observer
  window.ResizeObserver = globalThis.ResizeObserver = Observer
}

// jsdom не предоставляет часть того, что есть в Node и браузере.
if (typeof window !== 'undefined') {
  const { webcrypto, randomUUID } = require('node:crypto')
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { randomUUID, getRandomValues: (a) => webcrypto.getRandomValues(a) } })
  }
  globalThis.structuredClone ||= (value) => JSON.parse(JSON.stringify(value))
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } })
}
