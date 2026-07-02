import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import { extractFromDocument } from './extract'

// Exercises the real Readability extraction against fixture HTML via jsdom —
// the headless half of M2 (the other half, live injection, needs a browser).

function docFrom(html: string): Document {
  return new JSDOM(html, { url: 'https://example.com/article' }).window
    .document as unknown as Document
}

const PARAGRAPH =
  'The peregrine falcon is the fastest animal on Earth, reaching speeds over three hundred kilometers per hour during its hunting stoop. It preys on medium sized birds, striking them in mid air with a clenched foot and returning to catch the falling quarry. Once endangered by pesticides, the species has recovered across much of its former range thanks to captive breeding and legal protection. Falconers have prized the bird for centuries for its speed and trainability.'

const ARTICLE = `<!doctype html><html><head><title>Peregrine Falcon Facts</title></head>
<body>
  <nav>home about contact login</nav>
  <article>
    <h1>Peregrine Falcon Facts</h1>
    <p>${PARAGRAPH}</p>
    <p>${PARAGRAPH}</p>
  </article>
  <footer>copyright notice and unrelated boilerplate links</footer>
</body></html>`

describe('extractFromDocument', () => {
  it('pulls title and main text from an article', () => {
    const page = extractFromDocument(docFrom(ARTICLE), 'https://example.com/falcon')
    expect(page).not.toBeNull()
    expect(page!.title).toContain('Peregrine Falcon')
    expect(page!.body).toContain('fastest animal on Earth')
    expect(page!.url).toBe('https://example.com/falcon')
    expect(page!.wordCount).toBeGreaterThan(100)
    expect(page!.source).toBe('visit')
  })

  it('strips nav/footer boilerplate from the body', () => {
    const page = extractFromDocument(docFrom(ARTICLE), 'https://example.com/falcon')
    expect(page!.body).not.toContain('home about contact login')
  })

  it('returns null for a thin page below the word threshold', () => {
    const thin = `<!doctype html><html><head><title>Login</title></head>
      <body><main><h1>Sign in</h1><p>Enter your password.</p></main></body></html>`
    expect(extractFromDocument(docFrom(thin), 'https://example.com/login')).toBeNull()
  })
})
