import { describe, it, expect } from 'vitest'
import { parseQuery } from './parse-query'

const NOW = Date.UTC(2024, 5, 15, 12, 0, 0) // 2024-06-15 (test uses UTC-safe dates)

describe('parseQuery', () => {
  it('returns plain text with no filters', () => {
    expect(parseQuery('quantum computing')).toEqual({
      text: 'quantum computing',
      filters: {},
    })
  })

  it('extracts site: and strips it from the text', () => {
    const p = parseQuery('rust site:blog.rust-lang.org async')
    expect(p.text).toBe('rust async')
    expect(p.filters.site).toBe('blog.rust-lang.org')
  })

  it('normalizes site (drops scheme/www/path)', () => {
    expect(parseQuery('site:https://www.Example.com/path x').filters.site).toBe('example.com')
  })

  it('parses after:/before: absolute dates', () => {
    const p = parseQuery('report after:2024-01-01 before:2024-02-01')
    expect(p.text).toBe('report')
    expect(p.filters.since).toBe(Date.UTC(2024, 0, 1))
    expect(p.filters.until).toBe(Date.UTC(2024, 1, 1) + 86_400_000 - 1)
  })

  it('parses relative today/yesterday against now', () => {
    const p = parseQuery('notes since:yesterday', NOW)
    const startToday = new Date(NOW)
    startToday.setHours(0, 0, 0, 0)
    expect(p.filters.since).toBe(startToday.getTime() - 86_400_000)
  })

  it('ignores malformed filter values', () => {
    const p = parseQuery('x after:notadate site:')
    expect(p.text).toBe('x')
    expect(p.filters.since).toBeUndefined()
    expect(p.filters.site).toBeUndefined()
  })
})
