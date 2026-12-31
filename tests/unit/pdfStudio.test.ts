import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { produce } from 'immer'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { createDocument } from '../../src/renderer/src/core/document'
import type { ImageObject, LessonDocument } from '../../src/renderer/src/core/model'
import { countPdfPages, croppedDisplaySize, mergePdfs, sanitizeImageCrop } from '../../src/renderer/src/core/pdfStudio'
import { deserializeLesson, serializeLesson } from '../../src/renderer/src/core/serialization'

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])

async function makePdf(pageSizes: [number, number][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const [w, h] of pageSizes) doc.addPage([w, h])
  return doc.save()
}

describe('live image & PDF crop helpers', () => {
  it('validates, clamps and preserves optional PDF origin metadata', () => {
    expect(sanitizeImageCrop({ x: 0.1, y: 0.2, w: 0.5, h: 0.4, pdfName: ' lesson.pdf ', pdfPage: 2 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.5,
      h: 0.4,
      pdfName: 'lesson.pdf',
      pdfPage: 2
    })
    // Clamps width/height to stay inside [0, 1].
    expect(sanitizeImageCrop({ x: 0.6, y: 0.5, w: 0.8, h: 0.9 })).toEqual({
      x: 0.6,
      y: 0.5,
      w: 0.4,
      h: 0.5
    })
    // Rejects invalid/degenerate crops.
    expect(sanitizeImageCrop(null)).toBeNull()
    expect(sanitizeImageCrop({ x: -0.1, y: 0, w: 0.5, h: 0.5 })).toBeNull()
    expect(sanitizeImageCrop({ x: 0.98, y: 0, w: 0.5, h: 0.5 })).toBeNull()
    expect(sanitizeImageCrop({ x: 0, y: 0, w: 0.01, h: 0.5 })).toBeNull()
    expect(sanitizeImageCrop({ x: 0, y: 0, w: Number.NaN, h: 0.5 })).toBeNull()
  })

  it('computes aspect-preserving cropped display sizes within bounds', () => {
    expect(croppedDisplaySize(1000, 500, { x: 0, y: 0, w: 0.5, h: 1 }, 800, 800)).toEqual({ w: 500, h: 500 })
    const fitted = croppedDisplaySize(2000, 1000, { x: 0, y: 0, w: 1, h: 1 }, 1000, 1000)
    expect(fitted).toEqual({ w: 1000, h: 500 })
  })

  it('round-trips ImageObject.crop in .tboard and drops malformed crops safely', () => {
    const imgObj: ImageObject = {
      id: 'img1',
      type: 'image',
      x: 10,
      y: 20,
      w: 300,
      h: 200,
      assetId: 'a1',
      opacity: 1,
      name: 'sheet.pdf (p2)',
      crop: { x: 0.1, y: 0.15, w: 0.6, h: 0.5, pdfName: 'sheet.pdf', pdfPage: 2 }
    }
    const doc = produce(createDocument(), (d) => {
      d.assets['a1'] = { id: 'a1', mime: 'image/png', name: 'sheet.png', data: PNG }
      d.sections[0].pages[0].objects.push(imgObj as never)
    }) as LessonDocument

    const bytes = serializeLesson(doc, { appName: 'Test', appVersion: '1.0.0' })
    const { doc: back, warnings } = deserializeLesson(bytes)
    expect(warnings).toEqual([])
    expect((back.sections[0].pages[0].objects[0] as ImageObject).crop).toEqual(imgObj.crop)

    // Corrupt crop is dropped while the image itself stays openable.
    const files = unzipSync(bytes)
    const body = JSON.parse(strFromU8(files['document.json']))
    body.sections[0].pages[0].objects[0].crop = { x: -5, y: 0, w: 0, h: 0 }
    files['document.json'] = strToU8(JSON.stringify(body))
    const repaired = deserializeLesson(zipSync(files))
    const obj = repaired.doc.sections[0].pages[0].objects[0] as ImageObject
    expect(obj.id).toBe('img1')
    expect(obj.crop).toBeUndefined()
  })
})

describe('PDF merge & page counting', () => {
  it('merges multiple PDFs preserving page count and page dimensions', async () => {
    const pdfA = await makePdf([[595, 842]])
    const pdfB = await makePdf([
      [842, 595],
      [400, 600]
    ])
    expect(await countPdfPages(pdfA)).toBe(1)
    expect(await countPdfPages(pdfB)).toBe(2)

    const mergedBytes = await mergePdfs([pdfA, pdfB], { title: 'Combined', producer: 'TeachBoard Test' })
    expect(await countPdfPages(mergedBytes)).toBe(3)

    const loaded = await PDFDocument.load(mergedBytes)
    expect(loaded.getPage(0).getSize()).toEqual({ width: 595, height: 842 })
    expect(loaded.getPage(1).getSize()).toEqual({ width: 842, height: 595 })
    expect(loaded.getPage(2).getSize()).toEqual({ width: 400, height: 600 })

    await expect(mergePdfs([])).rejects.toThrow()
  })
})
