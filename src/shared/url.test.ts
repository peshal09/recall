import { describe, it, expect } from 'vitest'
import { normalizeUrl, domainOf, sha256Hex, countWords } from './url'

describe('normalizeUrl', () => {
  it('strips the fragment', () => {
    expect(normalizeUrl('https://example.com/a#section')).toBe(
      'https://example.com/a',
    )
  })
  it('drops tracking params but keeps real ones', () => {
    expect(
      normalizeUrl('https://example.com/a?utm_source=x&id=7&fbclid=abc'),
    ).toBe('https://example.com/a?id=7')
  })
  it('lowercases the host', () => {
    expect(normalizeUrl('https://Example.COM/A')).toBe('https://example.com/A')
  })
  it('returns the input unchanged when not a URL', () => {
    expect(normalizeUrl('not a url')).toBe('not a url')
  })
})

describe('domainOf', () => {
  it('extracts the hostname', () => {
    expect(domainOf('https://sub.Example.com/x')).toBe('sub.example.com')
  })
})

describe('sha256Hex', () => {
  it('produces a stable 64-char hex digest', async () => {
    const h = await sha256Hex('recall')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(await sha256Hex('recall')).toBe(h)
    expect(await sha256Hex('recall!')).not.toBe(h)
  })
})

describe('countWords', () => {
  it('counts whitespace-separated tokens', () => {
    expect(countWords('  one   two three ')).toBe(3)
    expect(countWords('')).toBe(0)
  })
})
