// Turn arbitrary user input into a safe FTS5 MATCH expression. Raw input passed
// straight to MATCH throws on FTS syntax (stray quotes, colons, operators), so
// we tokenize to word characters, quote each token as a literal, and prefix-match
// the final token for Google-style as-you-type. Returns '' when there's nothing
// searchable (callers should skip the query and show an empty state).

export function toFtsQuery(input: string): string {
  const tokens = input.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  if (tokens.length === 0) return ''
  // Prefix-match every token: as-you-type friendly and tolerant of morphology
  // (e.g. "constraint" matches "constraints"). Quoting keeps FTS operators literal.
  return tokens.map((t) => `"${t}"*`).join(' ')
}
