import { describe, expect, it } from 'vitest'
import { redirectTarget, safeRedirect } from '../redirect'

describe('safeRedirect', () => {
  it('accepts in-app paths', () => {
    expect(safeRedirect('/app/orders?page=2')).toBe('/app/orders?page=2')
  })

  it.each([undefined, null, 42, '', 'https://evil.test', '//evil.test/app', '/\\evil.test', '/login', 'app/orders'])(
    'falls back for %j',
    (target) => {
      expect(safeRedirect(target)).toBe('/app/dashboard')
    },
  )
})

describe('redirectTarget', () => {
  it('reads a string from state', () => {
    expect(redirectTarget({ state: { from: '/app/users' }, search: '' })).toBe('/app/users')
  })

  it('reads a Location object from state', () => {
    expect(redirectTarget({ state: { from: { pathname: '/app/orders', search: '?q=1', hash: '' } }, search: '' }))
      .toBe('/app/orders?q=1')
  })

  it('falls back to ?from= and validates it', () => {
    expect(redirectTarget({ state: null, search: '?from=%2Fapp%2Freports' })).toBe('/app/reports')
    expect(redirectTarget({ state: null, search: '?from=https%3A%2F%2Fevil.test' })).toBe('/app/dashboard')
  })
})
