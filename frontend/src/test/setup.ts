/**
 * Newer Node versions ship an experimental global `localStorage` that is unusable unless
 * `--localstorage-file` is given, and it shadows jsdom's. Install an in-memory Storage so
 * code under test (e.g. the persisted auth store) behaves like it does in a browser.
 */
function usable(storage: Storage | undefined): boolean {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false
    storage.setItem('__probe__', '1')
    storage.removeItem('__probe__')
    return true
  } catch {
    return false
  }
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  clear() { this.map.clear() }
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null }
  removeItem(key: string) { this.map.delete(key) }
  setItem(key: string, value: string) { this.map.set(key, String(value)) }
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  let current: Storage | undefined
  try { current = globalThis[name] } catch { current = undefined }
  if (!usable(current)) {
    Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true, writable: true })
  }
}
