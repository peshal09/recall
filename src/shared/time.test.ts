import { describe, it, expect } from 'vitest'
import { relativeTime } from './time'

const NOW = 1_700_000_000_000
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('relativeTime', () => {
  it('handles seconds, minutes, hours, days', () => {
    expect(relativeTime(NOW - 10_000, NOW)).toBe('just now')
    expect(relativeTime(NOW - 5 * MIN, NOW)).toBe('5m ago')
    expect(relativeTime(NOW - 3 * HOUR, NOW)).toBe('3h ago')
    expect(relativeTime(NOW - 2 * DAY, NOW)).toBe('2d ago')
  })
  it('rolls up to weeks/months/years', () => {
    expect(relativeTime(NOW - 14 * DAY, NOW)).toBe('2w ago')
    expect(relativeTime(NOW - 60 * DAY, NOW)).toBe('2mo ago')
    expect(relativeTime(NOW - 400 * DAY, NOW)).toBe('1y ago')
  })
  it('never shows negative for clock skew', () => {
    expect(relativeTime(NOW + 10_000, NOW)).toBe('just now')
  })
})
