// The DB worker wraps snippet matches in ⟦ ⟧ sentinels (injection-safe). Escape
// the text, then swap sentinels for <mark> at render time.
export function highlightSnippet(snippet: string): string {
  const escaped = snippet
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return escaped.replace(/⟦/g, '<mark>').replace(/⟧/g, '</mark>')
}
