import { describe, expect, it } from 'vitest'
import { stripImageMetadata } from '../../app/lib/image-metadata'

// Beobachtung im Audit 2026-11: Hintergrundbilder ohne EXIF/XMP speichern - Bilddaten bleiben unverändert.

const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(parts.flatMap(part => (typeof part === 'string' ? [...Buffer.from(part, 'latin1')] : part)))
const has = (data: Uint8Array, text: string) => Buffer.from(data).includes(Buffer.from(text, 'latin1'))

function jpegSegment(marker: number, payload: string): number[] {
  const length = payload.length + 2
  return [0xff, marker, length >> 8, length & 0xff, ...Buffer.from(payload, 'latin1')]
}

describe('stripImageMetadata: JPEG', () => {
  const scan = [0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x11, 0x22, 0xff, 0x00, 0x33, 0xff, 0xd9]
  const jpeg = bytes(
    [0xff, 0xd8], jpegSegment(0xe0, 'JFIF\0xx'), jpegSegment(0xe1, 'Exif\0\0GPS 50.36N 7.60E'), jpegSegment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'),
    jpegSegment(0xed, 'Photoshop 3.0\0IPTC'), jpegSegment(0xfe, 'Kommentar mit Name'), jpegSegment(0xe2, 'ICC_PROFILE\0farbe'),
    jpegSegment(0xdb, 'Q'.repeat(65)), scan
  )

  it('entfernt EXIF, XMP, IPTC und Kommentare, behält JFIF, Farbprofil, Tabellen und Bilddaten', () => {
    const clean = stripImageMetadata(jpeg, 'jpg')!
    expect(clean).not.toBeNull()
    for (const gone of ['Exif', 'GPS', 'xmpmeta', 'IPTC', 'Kommentar']) expect(has(clean, gone), gone).toBe(false)
    for (const kept of ['JFIF', 'ICC_PROFILE', 'QQQQ']) expect(has(clean, kept), kept).toBe(true)
    expect(Buffer.from(clean.subarray(clean.length - scan.length)).equals(Buffer.from(scan))).toBe(true)
  })

  it('ein Bild ohne Metadaten bleibt Byte für Byte gleich', () => {
    const plain = bytes([0xff, 0xd8], jpegSegment(0xe0, 'JFIF\0xx'), jpegSegment(0xdb, 'Q'.repeat(65)), scan)
    expect(Buffer.from(stripImageMetadata(plain, 'jpg')!).equals(Buffer.from(plain))).toBe(true)
  })

  it('alles nach dem Hauptbild fällt weg: Zusatzbilder (MPF) und das Video eines Motion Photo', () => {
    const embedded = bytes([0xff, 0xd8], jpegSegment(0xe1, 'Exif\0\0GPS 48.1N'), [0xff, 0xd9])
    const motion = bytes([0xff, 0xd8], jpegSegment(0xe2, 'MPF\0\0\0verzeichnis'), jpegSegment(0xdb, 'Q'.repeat(65)), scan, [...embedded], 'ftypmp42 Video mit GPS')
    const clean = stripImageMetadata(motion, 'jpg')!
    for (const gone of ['MPF', 'GPS', 'ftyp', 'Video']) expect(has(clean, gone), gone).toBe(false)
    expect(Buffer.from(clean.subarray(clean.length - scan.length)).equals(Buffer.from(scan))).toBe(true)
  })

  it('progressives JPEG: alle Scans bleiben, ein FF D9 in einer Tabelle beendet nichts', () => {
    const secondScan = [0xff, 0xc4, 0x00, 0x06, 0x10, 0x00, 0xff, 0xd9, 0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x44, 0xff, 0x00, 0x55]
    const progressive = bytes([0xff, 0xd8], jpegSegment(0xdb, 'Q'.repeat(65)), [0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x11, 0x22], secondScan, jpegSegment(0xfe, 'Kommentar'), [0xff, 0xd9])
    const clean = stripImageMetadata(progressive, 'jpg')!
    expect(has(clean, 'Kommentar')).toBe(false)
    expect(Buffer.from(clean).includes(Buffer.from(secondScan))).toBe(true)
    expect([...clean.subarray(clean.length - 2)]).toEqual([0xff, 0xd9])
  })

  it('kaputte Dateien werden abgelehnt statt mit Metadaten gespeichert', () => {
    expect(stripImageMetadata(bytes([0xff, 0xd8], [0xff, 0xe1, 0x40, 0x00], 'Exif'), 'jpg')).toBeNull()
    expect(stripImageMetadata(bytes([0xff, 0xd8, 0x00, 0x00]), 'jpg')).toBeNull()
  })
})

describe('stripImageMetadata: PNG', () => {
  // 1×1 PNG (wie in tests/e2e/background.spec.ts)
  const base = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const chunk = (type: string, data: string) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    return [...length, ...Buffer.from(type + data, 'latin1'), 0, 0, 0, 0]
  }

  it('entfernt eXIf und Text-Blöcke, das Bild selbst bleibt', () => {
    const ihdrEnd = 8 + 25
    const png = bytes([...base.subarray(0, ihdrEnd)], chunk('eXIf', 'MM\0*GPS'), chunk('tEXt', 'Author\0Anna'), chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0<x/>'), [...base.subarray(ihdrEnd)])
    const clean = stripImageMetadata(png, 'png')!
    expect(Buffer.from(clean).equals(base)).toBe(true)
  })

  it('ohne Metadaten unverändert, Angehängtes nach IEND fällt weg', () => {
    expect(Buffer.from(stripImageMetadata(base, 'png')!).equals(base)).toBe(true)
    expect(Buffer.from(stripImageMetadata(bytes([...base], 'GPS-Anhang'), 'png')!).equals(base)).toBe(true)
  })
})

describe('stripImageMetadata: WebP', () => {
  const riffChunk = (fourcc: string, data: number[]) => {
    const size = Buffer.alloc(4)
    size.writeUInt32LE(data.length)
    return [...Buffer.from(fourcc, 'latin1'), ...size, ...data, ...(data.length % 2 ? [0] : [])]
  }
  const webp = (chunks: number[][]) => {
    const body = chunks.flat()
    const size = Buffer.alloc(4)
    size.writeUInt32LE(4 + body.length)
    return bytes('RIFF', [...size], 'WEBP', body)
  }

  it('entfernt EXIF und XMP und löscht die Merker im VP8X-Kopf', () => {
    const vp8x = riffChunk('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const image = riffChunk('VP8L', [1, 2, 3])
    const clean = stripImageMetadata(webp([vp8x, image, riffChunk('EXIF', [...Buffer.from('GPS 50N')]), riffChunk('XMP ', [...Buffer.from('<x/>')])]), 'webp')!
    expect(has(clean, 'GPS')).toBe(false)
    expect(has(clean, 'XMP ')).toBe(false)
    expect(clean[20]).toBe(0) // VP8X-Merker
    expect(Buffer.from(clean).equals(Buffer.from(webp([riffChunk('VP8X', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), image])))).toBe(true)
  })
})
