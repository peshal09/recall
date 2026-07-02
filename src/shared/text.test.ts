import { describe, it, expect } from 'vitest'
import { collapseWhitespace, capWords } from './text'

describe('collapseWhitespace', () => {
  it('collapses newlines/tabs/multiple spaces and trims', () => {
    expect(collapseWhitespace('  a\n\n b\t c  ')).toBe('a b c')
  })
})

describe('capWords', () => {
  it('returns input unchanged when under the cap', () => {
    expect(capWords('one two three', 5)).toBe('one two three')
  })
  it('truncates to the first N words', () => {
    expect(capWords('a b c d e', 3)).toBe('a b c')
  })
})
