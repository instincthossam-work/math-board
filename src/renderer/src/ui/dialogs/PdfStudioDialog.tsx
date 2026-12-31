import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, FilePlus2, FileUp, Files, Scissors, Trash2 } from 'lucide-react'
import { allPages, newId } from '../../core/document'
import { exportPdf, safeFileName } from '../../core/exporter'
import type { Asset, ImageCrop, ImageObject } from '../../core/model'
import type { ImportedPdfPage } from '../../core/pdfImport'
import { countPdfPages, croppedDisplaySize, FULL_CROP, mergePdfs, sanitizeImageCrop } from '../../core/pdfStudio'
import { resources } from '../../core/resources'
import { useLocale, useT } from '../../i18n'
import { api, APP_NAME, APP_VERSION } from '../../platform'
import { useDoc } from '../../state/doc'
import { importPdfFile } from '../../state/files'
import { addObjects, centeredRect, getCurrentPage } from '../../state/ops'
import { useUi } from '../../state/ui'
import { Button, cx, Dialog } from '../primitives'

interface MergeEntry {
  id: string
  name: string
  bytes: Uint8Array
  pageCount: number
}

function close() {
  useUi.getState().closeDialog()
}

export function PdfStudioDialog({ initialTab = 'crop' }: { initialTab?: 'crop' | 'merge' }) {
  const t = useT()
  const rtl = useLocale() === 'ar'
  const [tab, setTab] = useState<'crop' | 'merge'>(initialTab)

  // Live PDF Crop state
  const [pdfFile, setPdfFile] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [pages, setPages] = useState<ImportedPdfPage[]>([])
  const [pageIdx, setPageIdx] = useState(0)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [crop, setCrop] = useState<ImageCrop>({ ...FULL_CROP })
  const [busy, setBusy] = useState(false)

  // Merge state
  const [mergeList, setMergeList] = useState<MergeEntry[]>([])

  const currentPdfPage = pages[pageIdx]
  useEffect(() => {
    if (!currentPdfPage) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(new Blob([currentPdfPage.image as BlobPart], { type: currentPdfPage.mime }))
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [currentPdfPage])

  const pickPdfForCrop = async () => {
    try {
      const picked = await api.pickFiles('pdf')
      if (!picked[0]) return
      setBusy(true)
      const { importPdf } = await import('../../core/pdfImport')
      const rendered = await importPdf(picked[0].bytes)
      if (!rendered.length) {
        useUi.getState().toast(t('msg.pdfNoPages'), 'error')
        return
      }
      setPdfFile(picked[0])
      setPages(rendered)
      setPageIdx(0)
      setCrop({ ...FULL_CROP })
    } catch (err) {
      useUi.getState().toast(t('msg.couldNotImportPdf', { error: err instanceof Error ? err.message : String(err) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  const updateCrop = (patch: Partial<ImageCrop>) => {
    setCrop((prev) => {
      const next = { ...prev, ...patch }
      const x = Math.max(0, Math.min(0.95, next.x))
      const y = Math.max(0, Math.min(0.95, next.y))
      const w = Math.max(0.05, Math.min(1 - x, next.w))
      const h = Math.max(0.05, Math.min(1 - y, next.h))
      return { x, y, w, h }
    })
  }

  const insertLiveCrop = () => {
    if (!pdfFile || !currentPdfPage) return
    const clean = sanitizeImageCrop({ ...crop, pdfName: pdfFile.name, pdfPage: pageIdx + 1 })
    if (!clean) return
    const page = getCurrentPage()
    const size = croppedDisplaySize(currentPdfPage.width, currentPdfPage.height, clean, page.width * 0.72, page.height * 0.72)
    const rect = centeredRect(size.w, size.h)
    const asset: Asset = { id: newId('a'), mime: currentPdfPage.mime, name: `${pdfFile.name} p${pageIdx + 1}`, data: currentPdfPage.image }
    const obj: ImageObject = {
      id: newId('o'),
      type: 'image',
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      assetId: asset.id,
      opacity: 1,
      name: `${pdfFile.name} (p${pageIdx + 1})`,
      crop: clean
    }
    addObjects([obj], 'Insert live PDF crop', true, [asset])
    useUi.getState().setTool('select')
    useUi.getState().toast(t('pdfStudio.cropInserted'), 'success')
    close()
  }

  const importAllPages = async () => {
    if (!pdfFile) return
    close()
    await importPdfFile(pdfFile)
  }

  const addPdfFilesForMerge = async () => {
    try {
      const picked = await api.pickFiles('pdf')
      if (!picked.length) return
      setBusy(true)
      const added: MergeEntry[] = []
      for (const f of picked) {
        const count = await countPdfPages(f.bytes)
        added.push({ id: newId('mp'), name: f.name, bytes: f.bytes, pageCount: count })
      }
      setMergeList((prev) => [...prev, ...added])
    } catch (err) {
      useUi.getState().toast(t('pdfStudio.mergeError', { error: err instanceof Error ? err.message : String(err) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  const addCurrentLesson = async () => {
    try {
      setBusy(true)
      const doc = useDoc.getState().doc
      const lessonPages = allPages(doc)
      const bytes = await exportPdf(doc, lessonPages, resources, 1.5, `${APP_NAME} ${APP_VERSION}`)
      const count = await countPdfPages(bytes)
      setMergeList((prev) => [...prev, { id: newId('mp'), name: `${safeFileName(doc.title)}.pdf`, bytes, pageCount: count }])
    } catch (err) {
      useUi.getState().toast(t('pdfStudio.mergeError', { error: err instanceof Error ? err.message : String(err) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  const moveMerge = (index: number, delta: -1 | 1) => {
    const next = index + delta
    if (next < 0 || next >= mergeList.length) return
    setMergeList((prev) => {
      const copy = prev.slice()
      ;[copy[index], copy[next]] = [copy[next], copy[index]]
      return copy
    })
  }

  const doMerge = async () => {
    if (!mergeList.length) return
    try {
      setBusy(true)
      const bytes = await mergePdfs(
        mergeList.map((m) => m.bytes),
        { title: 'Merged Lesson', producer: `${APP_NAME} ${APP_VERSION}` }
      )
      const saved = await api.saveExport({
        bytes,
        defaultName: `${safeFileName(useDoc.getState().doc.title)}-merged.pdf`,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      })
      if (saved) useUi.getState().toast(t('pdfStudio.mergeSuccess', { count: totalMergePages }), 'success')
    } catch (err) {
      useUi.getState().toast(t('pdfStudio.mergeError', { error: err instanceof Error ? err.message : String(err) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  const totalMergePages = mergeList.reduce((acc, m) => acc + m.pageCount, 0)

  return (
    <Dialog title={t('pdfStudio.title')} onClose={close} width={740} footer={<Button onClick={close}>{t('common.close')}</Button>}>
      <div className="pdf-studio" dir={rtl ? 'rtl' : 'ltr'}>
        <div className="memo-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'crop'}
            data-pdf-tab="crop"
            className={cx('memo-tab', tab === 'crop' && 'is-active')}
            onClick={() => setTab('crop')}
          >
            <Scissors size={15} /> <span>{t('pdfStudio.tabCrop')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'merge'}
            data-pdf-tab="merge"
            className={cx('memo-tab', tab === 'merge' && 'is-active')}
            onClick={() => setTab('merge')}
          >
            <Files size={15} /> <span>{t('pdfStudio.tabMerge')}</span>
          </button>
        </div>

        {tab === 'crop' && (
          <div className="memo-panel">
            <div className="memo-row">
              <Button variant="primary" disabled={busy} onClick={() => void pickPdfForCrop()}>
                <FileUp size={15} /> {t('pdfStudio.pickPdf')}
              </Button>
              {pdfFile && (
                <span className="pdf-studio__file">
                  {pdfFile.name} ({pageIdx + 1} / {pages.length})
                </span>
              )}
              {pages.length > 1 && (
                <div className="pdf-studio__pager">
                  <Button small disabled={pageIdx <= 0} onClick={() => setPageIdx((i) => Math.max(0, i - 1))}>
                    {t('common.previous')}
                  </Button>
                  <Button small disabled={pageIdx >= pages.length - 1} onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))}>
                    {t('common.next')}
                  </Button>
                </div>
              )}
            </div>

            {previewUrl ? (
              <>
                <div className="crop-preview" dir="ltr">
                  <div className="crop-stage">
                    <img src={previewUrl} alt={`PDF page ${pageIdx + 1}`} />
                    <div
                      className="crop-box"
                      style={{
                        left: `${crop.x * 100}%`,
                        top: `${crop.y * 100}%`,
                        width: `${crop.w * 100}%`,
                        height: `${crop.h * 100}%`
                      }}
                    />
                  </div>
                </div>
                <div className="crop-controls">
                  <label>
                    <span>{t('crop.x')}: {Math.round(crop.x * 100)}%</span>
                    <input type="range" min={0} max={95} value={Math.round(crop.x * 100)} onChange={(e) => updateCrop({ x: Number(e.target.value) / 100 })} />
                  </label>
                  <label>
                    <span>{t('crop.y')}: {Math.round(crop.y * 100)}%</span>
                    <input type="range" min={0} max={95} value={Math.round(crop.y * 100)} onChange={(e) => updateCrop({ y: Number(e.target.value) / 100 })} />
                  </label>
                  <label>
                    <span>{t('crop.width')}: {Math.round(crop.w * 100)}%</span>
                    <input type="range" min={5} max={100} value={Math.round(crop.w * 100)} onChange={(e) => updateCrop({ w: Number(e.target.value) / 100 })} />
                  </label>
                  <label>
                    <span>{t('crop.height')}: {Math.round(crop.h * 100)}%</span>
                    <input type="range" min={5} max={100} value={Math.round(crop.h * 100)} onChange={(e) => updateCrop({ h: Number(e.target.value) / 100 })} />
                  </label>
                </div>
                <div className="memo-actions">
                  <Button small onClick={() => setCrop({ ...FULL_CROP })}>
                    {t('crop.reset')}
                  </Button>
                  <Button variant="primary" onClick={insertLiveCrop}>
                    {t('pdfStudio.insertCrop')}
                  </Button>
                  <Button onClick={() => void importAllPages()}>{t('pdfStudio.importAll')}</Button>
                </div>
              </>
            ) : (
              <p className="dialog__hint">{t('pdfStudio.cropHint')}</p>
            )}
          </div>
        )}

        {tab === 'merge' && (
          <div className="memo-panel">
            <div className="memo-row">
              <Button variant="primary" disabled={busy} onClick={() => void addPdfFilesForMerge()}>
                <FilePlus2 size={15} /> {t('pdfStudio.addFiles')}
              </Button>
              <Button disabled={busy} data-pdf-add-lesson onClick={() => void addCurrentLesson()}>
                {t('pdfStudio.addCurrentLesson')}
              </Button>
              {mergeList.length > 0 && (
                <Button small onClick={() => setMergeList([])}>
                  {t('pdfStudio.clearAll')}
                </Button>
              )}
            </div>

            {mergeList.length === 0 ? (
              <p className="dialog__hint">{t('pdfStudio.mergeEmpty')}</p>
            ) : (
              <ul className="pdf-merge-list">
                {mergeList.map((item, idx) => (
                  <li key={item.id} className="pdf-merge-item">
                    <span className="pdf-merge-item__name">{item.name}</span>
                    <span className="pdf-merge-item__pages" dir="ltr">
                      {item.pageCount} p
                    </span>
                    <Button small disabled={idx === 0} onClick={() => moveMerge(idx, -1)} aria-label={t('pdfStudio.moveUp')}>
                      <ArrowUp size={14} />
                    </Button>
                    <Button small disabled={idx === mergeList.length - 1} onClick={() => moveMerge(idx, 1)} aria-label={t('pdfStudio.moveDown')}>
                      <ArrowDown size={14} />
                    </Button>
                    <Button small onClick={() => setMergeList((prev) => prev.filter((x) => x.id !== item.id))} aria-label={t('common.delete')}>
                      <Trash2 size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="memo-actions">
              <span className="pdf-studio__total" data-pdf-merge-total>
                {t('pdfStudio.totalPages', { count: totalMergePages })}
              </span>
              <Button variant="primary" disabled={!mergeList.length || busy} onClick={() => void doMerge()}>
                {t('pdfStudio.mergeSave')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
