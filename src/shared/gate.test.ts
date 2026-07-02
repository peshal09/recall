import { describe, it, expect } from 'vitest'
import { shouldIndex, isPausedNow } from './gate'
import { DEFAULT_SETTINGS, type Settings } from './settings'

const NOW = 1_700_000_000_000
function settings(over: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...over }
}
function gate(over: Partial<Parameters<typeof shouldIndex>[0]>) {
  return shouldIndex({ url: 'https://example.com/article', settings: settings(), now: NOW, ...over })
}

describe('shouldIndex — allow', () => {
  it('indexes an ordinary article', () => {
    expect(gate({}).index).toBe(true)
  })
})

describe('shouldIndex — hard skips', () => {
  it('skips non-http schemes', () => {
    expect(gate({ url: 'chrome://extensions' })).toMatchObject({ index: false, reason: 'not-http' })
  })
  it('skips when globally paused', () => {
    expect(gate({ settings: settings({ paused: true }) })).toMatchObject({ index: false, reason: 'paused' })
  })
  it('skips during a timed pause, resumes after it expires', () => {
    const s = settings({ pausedUntil: NOW + 60_000 })
    expect(shouldIndex({ url: 'https://example.com', settings: s, now: NOW }).index).toBe(false)
    expect(shouldIndex({ url: 'https://example.com', settings: s, now: NOW + 61_000 }).index).toBe(true)
  })
  it('skips blocklisted domains', () => {
    expect(gate({ settings: settings({ blocklist: ['example.com'] }) })).toMatchObject({ index: false, reason: 'blocked-site' })
  })
  it('skips pages below the word threshold', () => {
    expect(gate({ wordCount: 40 })).toMatchObject({ index: false, reason: 'too-short' })
  })
})

describe('shouldIndex — sensitive detection', () => {
  it('skips any page with a password field', () => {
    expect(gate({ hasPasswordField: true })).toMatchObject({ index: false, reason: 'password-field' })
  })
  it('skips auth/checkout paths', () => {
    expect(gate({ url: 'https://shop.com/checkout/payment' })).toMatchObject({ index: false, reason: 'sensitive-path' })
    expect(gate({ url: 'https://login.example.com/' })).toMatchObject({ index: false, reason: 'sensitive-path' })
  })
  it('skips bundled banking/webmail domains and .gov', () => {
    expect(gate({ url: 'https://www.chase.com/home' })).toMatchObject({ index: false, reason: 'sensitive-category', category: 'banking' })
    expect(gate({ url: 'https://mail.google.com/mail/u/0' })).toMatchObject({ index: false, reason: 'sensitive-category', category: 'webmail' })
    expect(gate({ url: 'https://www.irs.gov/forms' })).toMatchObject({ index: false, reason: 'sensitive-category', category: 'gov' })
  })
  it('does not flag a lookalike domain (accountants.com) as an account path', () => {
    expect(gate({ url: 'https://accountants.com/services' }).index).toBe(true)
  })
})

describe('shouldIndex — overrides & precedence', () => {
  it('allowlist bypasses sensitive detection', () => {
    expect(gate({ url: 'https://www.chase.com/home', settings: settings({ allowlist: ['www.chase.com'] }) }).index).toBe(true)
  })
  it('allowlist does NOT bypass pause or blocklist', () => {
    expect(gate({ url: 'https://www.chase.com', settings: settings({ allowlist: ['www.chase.com'], paused: true }) })).toMatchObject({ reason: 'paused' })
  })
  it('respects a disabled category', () => {
    const s = settings({ sensitiveCategories: { ...DEFAULT_SETTINGS.sensitiveCategories, adult: false } })
    expect(shouldIndex({ url: 'https://www.pornhub.com/x', settings: s, now: NOW }).index).toBe(true)
  })
})

describe('isPausedNow', () => {
  it('true for global or unexpired timed pause', () => {
    expect(isPausedNow(settings({ paused: true }), NOW)).toBe(true)
    expect(isPausedNow(settings({ pausedUntil: NOW + 1 }), NOW)).toBe(true)
    expect(isPausedNow(settings({ pausedUntil: NOW - 1 }), NOW)).toBe(false)
  })
})
