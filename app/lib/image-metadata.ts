// app/lib/image-metadata.ts

/**
 * Metadaten aus hochgeladenen Hintergrundbildern entfernen (Beobachtung im Audit 2026-11): Ein Foto trägt oft Ort,
 * Gerät und Aufnahmezeit (EXIF, XMP, IPTC), und bei einem sichtbaren Event ist das Bild öffentlich abrufbar. Ohne
 * Bildbibliothek: Die Dateien werden nicht neu kodiert, nur die Blöcke mit Metadaten fallen weg - die Bilddaten
 * bleiben Byte für Byte, wie sie waren.
 *
 * - JPEG: APP1 (EXIF, XMP), APP12, APP13 (IPTC/Photoshop) und Kommentare (COM). APP0 (JFIF), APP2 (Farbprofil) und
 *   APP14 (Adobe, Farbumrechnung) bleiben.
 * - PNG: eXIf, tEXt, zTXt, iTXt, tIME.
 * - WebP: die Blöcke EXIF und „XMP “ samt der Merker im VP8X-Kopf.
 *
 * Folge: Die Ausrichtung aus EXIF geht mit verloren - ein hochkant fotografiertes Bild vorher gerade drehen.
 * Gibt null zurück, wenn die Datei nicht so aufgebaut ist wie erwartet (dann wird sie abgelehnt, statt sie mit
 * Metadaten zu speichern).
 */
export function stripImageMetadata(data: Uint8Array, extension: 'png' | 'jpg' | 'webp'): Uint8Array | null {
  try {
    if (extension === 'jpg') return stripJpeg(data)
    if (extension === 'png') return stripPng(data)
    return stripWebp(data)
  } catch {
    return null
  }
}

const JPEG_DROP = new Set([0xe1, 0xec, 0xed, 0xfe])

function stripJpeg(data: Uint8Array): Uint8Array | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null
  const parts: Uint8Array[] = [data.subarray(0, 2)]
  let at = 2
  while (at < data.length) {
    if (data[at] !== 0xff) return null
    // Füllbytes 0xFF vor einem Marker sind erlaubt.
    let markerAt = at
    while (markerAt + 1 < data.length && data[markerAt + 1] === 0xff) markerAt++
    if (markerAt + 1 >= data.length) return null
    const marker = data[markerAt + 1]
    if (marker === 0xd9) { // EOI: Ende, auch angehängte Daten bleiben
      parts.push(data.subarray(at))
      return concat(parts)
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { // ohne Länge
      parts.push(data.subarray(at, markerAt + 2))
      at = markerAt + 2
      continue
    }
    if (markerAt + 3 >= data.length) return null
    const length = (data[markerAt + 2] << 8) | data[markerAt + 3]
    if (length < 2) return null
    const end = markerAt + 2 + length
    if (end > data.length) return null
    if (marker === 0xda) { // SOS: ab hier Bilddaten bis zum Ende, unverändert
      parts.push(data.subarray(at))
      return concat(parts)
    }
    if (!JPEG_DROP.has(marker)) parts.push(data.subarray(at, end))
    at = end
  }
  return null
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'])

function stripPng(data: Uint8Array): Uint8Array | null {
  if (data.length < 8 || PNG_SIGNATURE.some((byte, i) => data[i] !== byte)) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const parts: Uint8Array[] = [data.subarray(0, 8)]
  let at = 8
  while (at < data.length) {
    if (at + 12 > data.length) return null
    const length = view.getUint32(at)
    const type = String.fromCharCode(...data.subarray(at + 4, at + 8))
    const end = at + 12 + length
    if (end > data.length) return null
    if (!PNG_DROP.has(type)) parts.push(data.subarray(at, end))
    at = end
    if (type === 'IEND') {
      if (at < data.length) parts.push(data.subarray(at))
      return concat(parts)
    }
  }
  return null
}

function stripWebp(data: Uint8Array): Uint8Array | null {
  const text = (from: number) => String.fromCharCode(...data.subarray(from, from + 4))
  if (data.length < 12 || text(0) !== 'RIFF' || text(8) !== 'WEBP') return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const riffEnd = Math.min(data.length, 8 + view.getUint32(4, true))
  const chunks: Uint8Array[] = []
  let at = 12
  while (at < riffEnd) {
    if (at + 8 > riffEnd) return null
    const fourcc = text(at)
    const size = view.getUint32(at + 4, true)
    const end = at + 8 + size + (size % 2)
    if (end > riffEnd + (size % 2)) return null
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
      const chunk = data.slice(at, Math.min(end, data.length))
      // VP8X-Merker: Bit 3 EXIF, Bit 2 XMP - die Blöcke gibt es nicht mehr.
      if (fourcc === 'VP8X' && chunk.length > 8) chunk[8] &= ~0x0c
      chunks.push(chunk)
    }
    at = end
  }
  const body = concat(chunks)
  const header = new Uint8Array(12)
  header.set(data.subarray(0, 12))
  new DataView(header.buffer).setUint32(4, 4 + body.length, true)
  return concat([header, body])
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}
