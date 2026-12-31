import { PDFDocument } from 'pdf-lib'
import type { ImageCrop } from './model'

/**
 * Non-destructive live image / PDF crop helpers and multi-file PDF merging.
 * Pure & DOM-free so unit tests run directly in Node.
 */

export const FULL_CROP: ImageCrop = { x: 0, y: 0, w: 1, h: 1 }

const MIN_CROP_SIZE = 0.05
const MAX_CROP_OFFSET = 0.95
const round4 = (n: number): number => Math.round(n * 10000) / 10000

/** Validates and clamps a normalized crop rectangle, or returns null. */
export function sanitizeImageCrop(raw: unknown): ImageCrop | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.x !== 'number' || typeof r.y !== 'number' || typeof r.w !== 'number' || typeof r.h !== 'number') {
    return null
  }
  if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) {
    return null
  }
  if (r.x < 0 || r.x > MAX_CROP_OFFSET || r.y < 0 || r.y > MAX_CROP_OFFSET) return null
  if (r.w < MIN_CROP_SIZE || r.w > 1 || r.h < MIN_CROP_SIZE || r.h > 1) return null
  const w = Math.min(r.w, 1 - r.x)
  const h = Math.min(r.h, 1 - r.y)
  if (w < MIN_CROP_SIZE || h < MIN_CROP_SIZE) return null

  const out: ImageCrop = { x: round4(r.x), y: round4(r.y), w: round4(w), h: round4(h) }
  if (typeof r.pdfName === 'string') {
    const trimmed = r.pdfName.trim()
    if (trimmed.length >= 1 && trimmed.length <= 200) out.pdfName = trimmed
  }
  if (typeof r.pdfPage === 'number' && Number.isInteger(r.pdfPage) && r.pdfPage >= 1 && r.pdfPage <= 10000) {
    out.pdfPage = r.pdfPage
  }
  return out
}

/** Display size for a cropped region, fitting within maxW × maxH while preserving aspect ratio. */
export function croppedDisplaySize(
  naturalW: number,
  naturalH: number,
  crop: ImageCrop,
  maxW: number,
  maxH: number
): { w: number; h: number } {
  const srcW = Math.max(1, naturalW * crop.w)
  const srcH = Math.max(1, naturalH * crop.h)
  const scale = Math.min(1, Math.max(0.01, maxW / srcW), Math.max(0.01, maxH / srcH))
  return { w: Math.max(8, srcW * scale), h: Math.max(8, srcH * scale) }
}

/** Returns true when a crop covers effectively the whole source image. */
export function isFullCrop(crop: ImageCrop): boolean {
  return crop.x <= 0.001 && crop.y <= 0.001 && crop.w >= 0.999 && crop.h >= 0.999
}

/** Counts pages in a PDF buffer using pdf-lib. */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return doc.getPageCount()
}

/** Merges multiple PDF buffers in order into a single PDF document. */
export async function mergePdfs(
  files: Uint8Array[],
  meta: { title?: string; producer?: string } = {}
): Promise<Uint8Array> {
  if (!files.length) throw new Error('At least one PDF file is required to merge.')
  const merged = await PDFDocument.create()
  if (meta.title) merged.setTitle(meta.title)
  if (meta.producer) {
    merged.setProducer(meta.producer)
    merged.setCreator(meta.producer)
  }
  merged.setCreationDate(new Date())
  for (const bytes of files) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
    const indices = src.getPageIndices()
    const copied = await merged.copyPages(src, indices)
    for (const page of copied) merged.addPage(page)
  }
  return merged.save()
}
