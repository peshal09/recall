// Pure text helpers used by the content-script extractor (unit-tested).

/** Collapse runs of whitespace to single spaces and trim. */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** Cap to the first `max` whitespace-separated words (protects storage and
 *  index time on very long pages — plan §11). */
export function capWords(s: string, max: number): string {
  const words = s.split(/\s+/)
  return words.length <= max ? s : words.slice(0, max).join(' ')
}
