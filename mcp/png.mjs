/**
 * Zero-dependency Node RGBA <-> PNG encoder/decoder (uses built-in node:zlib only).
 * Supports standard 8-bit RGB/RGBA PNGs emitted by Chromium CDP Page.captureScreenshot.
 */
import { deflateSync, inflateSync } from 'node:zlib'

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const head = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head, data])), 0)
  return Buffer.concat([len, head, data, crc])
}

export function encodeRgbaToPng({ width, height, rgba }) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 3 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

export function decodePngToRgba(png) {
  let offset = 8
  let width = 0
  let height = 0
  let colorType = 6
  const idat = []
  while (offset + 8 <= png.length) {
    const len = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    const data = png.subarray(offset + 8, offset + 8 + len)
    offset += 12 + len
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4
  const stride = width * bpp
  const inflated = inflateSync(Buffer.concat(idat))
  const raw = new Uint8Array(height * stride)
  let src = 0
  for (let y = 0; y < height; y++) {
    const filter = inflated[src++]
    const rowOff = y * stride
    for (let x = 0; x < stride; x++) {
      const v = inflated[src++]
      const a = x >= bpp ? raw[rowOff + x - bpp] : 0
      const b = y > 0 ? raw[rowOff - stride + x] : 0
      const c = x >= bpp && y > 0 ? raw[rowOff - stride + x - bpp] : 0
      raw[rowOff + x] =
        filter === 0
          ? v
          : filter === 1
            ? (v + a) & 255
            : filter === 2
              ? (v + b) & 255
              : filter === 3
                ? (v + ((a + b) >> 1)) & 255
                : (v + paeth(a, b, c)) & 255
    }
  }
  if (bpp === 4) return { width, height, rgba: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength) }
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0, j = 0; i < raw.length; i += 3, j += 4) {
    rgba[j] = raw[i]
    rgba[j + 1] = raw[i + 1]
    rgba[j + 2] = raw[i + 2]
    rgba[j + 3] = 255
  }
  return { width, height, rgba }
}
