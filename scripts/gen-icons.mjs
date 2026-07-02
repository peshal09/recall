// Dependency-free icon generator: writes brand-colored rounded-square PNGs with
// a simple "memory dot" motif to public/icons/. Run: node scripts/gen-icons.mjs
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
mkdirSync(OUT, { recursive: true })

const ACCENT = [47, 109, 246] // #2f6df6
const WHITE = [255, 255, 255]

function crc32(buf) {
  let c = ~0
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

function encodePng(size, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4
      const o = y * (size * 4 + 1) + 1 + x * 4
      raw[o] = pixels[p]
      raw[o + 1] = pixels[p + 1]
      raw[o + 2] = pixels[p + 2]
      raw[o + 3] = pixels[p + 3]
    }
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function makeIcon(size) {
  const px = new Uint8Array(size * size * 4)
  const r = size * 0.22 // corner radius
  const cx = size * 0.5
  const cy = size * 0.5
  const dotR = size * 0.16
  const inCorner = (x, y) => {
    // rounded-rect membership
    const nx = Math.min(x, size - x)
    const ny = Math.min(y, size - y)
    if (nx >= r || ny >= r) return true
    const dx = r - nx
    const dy = r - ny
    return dx * dx + dy * dy <= r * r
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      if (!inCorner(x + 0.5, y + 0.5)) {
        px[i + 3] = 0
        continue
      }
      // brand fill; white dot in the center as the "memory" motif
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      const col = d <= dotR ? WHITE : ACCENT
      px[i] = col[0]
      px[i + 1] = col[1]
      px[i + 2] = col[2]
      px[i + 3] = 255
    }
  }
  return encodePng(size, px)
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(OUT, `icon${size}.png`), makeIcon(size))
  console.log(`wrote icon${size}.png`)
}
