import { describe, it, expect } from 'vitest'
import { toFtsQuery } from './query'

describe('toFtsQuery', () => {
  it('quotes each token and prefix-matches the last', () => {
    expect(toFtsQuery('bm25 ranking')).toBe('"bm25" "ranking"*')
  })
  it('prefix-matches a single token', () => {
    expect(toFtsQuery('wombat')).toBe('"wombat"*')
  })
  it('strips FTS operators/punctuation that would otherwise throw', () => {
    expect(toFtsQuery('c++ : "foo" AND')).toBe('"c" "foo" "and"*')
  })
  it('returns empty string for blank/punctuation-only input', () => {
    expect(toFtsQuery('   ')).toBe('')
    expect(toFtsQuery('!!!')).toBe('')
  })
})
