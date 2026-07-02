// Defense-in-depth redaction: scrub card numbers, SSNs, long digit runs, and
// (optionally) emails from page text before it is stored — even on allowed
// pages. Pure and local. Applied at the single write choke point (the DB worker).

const PLACEHOLDER = '[redacted]'

function luhnValid(digits: string): boolean {
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

export function redact(text: string, opts: { email?: boolean } = {}): string {
  let out = text

  if (opts.email) {
    out = out.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, PLACEHOLDER)
  }

  // SSN (###-##-####).
  out = out.replace(/\b\d{3}-\d{2}-\d{4}\b/g, PLACEHOLDER)

  // Credit-card-like runs (13–19 digits, optional space/dash separators between
  // digits only) that pass the Luhn check.
  out = out.replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => {
    const digits = m.replace(/[ -]/g, '')
    return digits.length >= 13 && digits.length <= 19 && luhnValid(digits)
      ? PLACEHOLDER
      : m
  })

  // Any remaining long unbroken digit run (unformatted cards, account/ID numbers).
  out = out.replace(/\b\d{12,}\b/g, PLACEHOLDER)

  return out
}
