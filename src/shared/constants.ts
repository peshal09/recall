// Shared thresholds used by the extractor and the gate.
export const MIN_WORDS = 100 // skip nav pages, search results, empty/thin pages
export const MAX_WORDS = 5000 // cap stored body to protect storage + index time
