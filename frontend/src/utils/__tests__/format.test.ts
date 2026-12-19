import { describe, expect, it } from 'vitest'
import { getErrorMessage, retryAfterSeconds } from '../format'

const apiError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  ({ response: { status, data, headers } })

describe('getErrorMessage', () => {
  it('prefers the first validation error', () => {
    expect(getErrorMessage(apiError(422, { message: 'Invalid.', errors: { email: ['Email taken.'] } }))).toBe('Email taken.')
  })

  it('uses the API message when there are no field errors', () => {
    expect(getErrorMessage(apiError(422, { message: 'You cannot approve your own expense.' })))
      .toBe('You cannot approve your own expense.')
  })

  it('shows the API message on 429', () => {
    expect(getErrorMessage(apiError(429, { message: 'Too many login attempts. Try again in 60 seconds.' }, { 'retry-after': '60' })))
      .toBe('Too many login attempts. Try again in 60 seconds.')
  })

  it('builds a message from Retry-After when a 429 has no message', () => {
    expect(getErrorMessage(apiError(429, {}, { 'retry-after': '30' }))).toBe('Too many attempts. Try again in 30 seconds.')
    expect(getErrorMessage(apiError(429, {}, { 'retry-after': '1' }))).toBe('Too many attempts. Try again in 1 second.')
    expect(getErrorMessage(apiError(429, {}))).toBe('Too many attempts. Please wait a moment and try again.')
  })

  it('falls back for unknown errors', () => {
    expect(getErrorMessage(undefined, 'Nope')).toBe('Nope')
    expect(getErrorMessage(new Error('Network Error'))).toBe('Network Error')
  })
})

describe('retryAfterSeconds', () => {
  it('parses seconds and HTTP dates', () => {
    expect(retryAfterSeconds(apiError(429, {}, { 'retry-after': '12' }))).toBe(12)
    const inTen = new Date(Date.now() + 10_000).toUTCString()
    const secs = retryAfterSeconds(apiError(429, {}, { 'retry-after': inTen }))
    expect(secs).toBeGreaterThanOrEqual(8)
    expect(secs).toBeLessThanOrEqual(11)
    expect(retryAfterSeconds(apiError(429, {}))).toBeNull()
  })
})
