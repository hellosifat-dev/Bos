import { describe, expect, it } from 'vitest'
import { hasPermission } from '../permissions'

describe('hasPermission', () => {
  it('matches an exact slug', () => {
    expect(hasPermission(['orders.view'], 'orders.view')).toBe(true)
    expect(hasPermission(['orders.view'], 'orders.create')).toBe(false)
  })

  it('treats * as every permission', () => {
    expect(hasPermission(['*'], 'salary.edit')).toBe(true)
  })

  it('supports module wildcards', () => {
    expect(hasPermission(['orders.*'], 'orders.cancel')).toBe(true)
    expect(hasPermission(['orders.*'], 'inventory.view')).toBe(false)
  })

  it('does not let a module wildcard match a different module with the same prefix', () => {
    expect(hasPermission(['order.*'], 'orders.view')).toBe(false)
  })

  it('allows an empty slug (no permission required)', () => {
    expect(hasPermission([], '')).toBe(true)
  })

  it('denies when there are no permissions', () => {
    expect(hasPermission([], 'users.view')).toBe(false)
  })
})
