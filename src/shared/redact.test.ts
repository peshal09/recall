import { describe, it, expect } from 'vitest'
import { redact } from './redact'

describe('redact', () => {
  it('scrubs a Luhn-valid credit card (spaced or solid)', () => {
    expect(redact('pay 4111 1111 1111 1111 now')).toBe('pay [redacted] now')
    expect(redact('card 4111111111111111 end')).toBe('card [redacted] end')
  })
  it('scrubs SSNs', () => {
    expect(redact('ssn 123-45-6789 ok')).toBe('ssn [redacted] ok')
  })
  it('scrubs long digit runs (unformatted numbers/IDs)', () => {
    expect(redact('acct 123456789012 x')).toBe('acct [redacted] x')
  })
  it('leaves short numbers and prose alone', () => {
    expect(redact('order 12345 shipped in 2024')).toBe('order 12345 shipped in 2024')
  })
  it('redacts emails only when enabled', () => {
    expect(redact('reach me at a.b@mail.com', { email: true })).toBe('reach me at [redacted]')
    expect(redact('reach me at a.b@mail.com')).toBe('reach me at a.b@mail.com')
  })
})
