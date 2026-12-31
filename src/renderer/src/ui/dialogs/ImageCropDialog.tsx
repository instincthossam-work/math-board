import { useEffect, useState } from 'react'
import type { Id, ImageCrop, ImageObject } from '../../core/model'
import { croppedDisplaySize, FULL_CROP, isFullCrop, sanitizeImageCrop } from '../../core/pdfStudio'
import { useLocale, useT } from '../../i18n'
import { currentPage, useDoc } from '../../state/doc'
import { updateObjects } from '../../state/ops'
import { useUi } from '../../state/ui'
import { Button, Dialog } from '../primitives'

function close() {
  useUi.getState().closeDialog()
}

export function ImageCropDialog({ objectId }: { objectId: Id }) {
  const t = useT()
  const rtl = useLocale() === 'ar'
  const page = useDoc((s) => currentPage(s))
  const obj = page.objects.find((o) => o.id === objectId && o.type === 'image') as ImageObject | undefined
  const asset = useDoc((s) => (obj ? s.doc.assets[obj.assetId] : undefined))

  const [crop, setCrop] = useState<ImageCrop>(() => obj?.crop ?? { ...FULL_CROP })
  const [url, setUrl] = useState<string | null>(null)
  const [nat, setNat] = useState<{ w: number; h: number }>({ w: 800, h: 600 })

  useEffect(() => {
    if (!asset) return
    const nextUrl = URL.createObjectURL(new Blob([asset.data as BlobPart], { type: asset.mime }))
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [asset])

  if (!obj || !asset) {
    return (
      <Dialog title={t('crop.title')} onClose={close} width={440} footer={<Button onClick={close}>{t('common.close')}</Button>}>
        <p className="dialog__text">{t('crop.missing')}</p>
      </Dialog>
    )
  }

  const update = (patch: Partial<ImageCrop>) => {
    setCrop((prev) => {
      const next: ImageCrop = { ...prev, ...patch }
      const x = Math.max(0, Math.min(0.95, next.x))
      const y = Math.max(0, Math.min(0.95, next.y))
      const w = Math.max(0.05, Math.min(1 - x, next.w))
      const h = Math.max(0.05, Math.min(1 - y, next.h))
      return { ...(obj.crop?.pdfName ? { pdfName: obj.crop.pdfName } : {}), ...(obj.crop?.pdfPage ? { pdfPage: obj.crop.pdfPage } : {}), x, y, w, h }
    })
  }

  const makeSquare = () => {
    const side = Math.min(1, nat.w > nat.h ? nat.h / nat.w : nat.w / nat.h)
    const cw = nat.w > nat.h ? side : 1
    const ch = nat.w > nat.h ? 1 : side
    update({ x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch })
  }

  const apply = () => {
    const clean = sanitizeImageCrop(crop)
    if (!clean) return
    const prevCrop = obj.crop ?? FULL_CROP
    // Estimate full rendered scale from the existing object box so recropping preserves visual scale.
    const fullW = obj.w / prevCrop.w
    const fullH = obj.h / prevCrop.h
    const nextSize = croppedDisplaySize(fullW, fullH, clean, page.width * 0.9, page.height * 0.9)
    const cx = obj.x + obj.w / 2
    const cy = obj.y + obj.h / 2
    updateObjects([obj.id], 'Crop image', (o) =>
      o.type === 'image'
        ? {
            ...o,
            x: cx - nextSize.w / 2,
            y: cy - nextSize.h / 2,
            w: nextSize.w,
            h: nextSize.h,
            crop: isFullCrop(clean) && !clean.pdfName ? undefined : clean
          }
        : o
    )
    useUi.getState().toast(t('crop.applied'), 'success')
    close()
  }

  const title = obj.crop?.pdfName ? t('crop.pdfTitle', { name: obj.crop.pdfName, page: obj.crop.pdfPage ?? 1 }) : t('crop.title')

  return (
    <Dialog
      title={title}
      onClose={close}
      width={620}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" data-crop-apply onClick={apply}>
            {t('crop.apply')}
          </Button>
        </>
      }
    >
      <div className="crop-dialog" dir={rtl ? 'rtl' : 'ltr'}>
        <div className="crop-preview" dir="ltr">
          {url && (
            <div className="crop-stage">
              <img src={url} alt={obj.name} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 800, h: e.currentTarget.naturalHeight || 600 })} />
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
          )}
        </div>
        <div className="crop-controls">
          <label>
            <span>{t('crop.x')}: {Math.round(crop.x * 100)}%</span>
            <input type="range" min={0} max={95} value={Math.round(crop.x * 100)} onChange={(e) => update({ x: Number(e.target.value) / 100 })} />
          </label>
          <label>
            <span>{t('crop.y')}: {Math.round(crop.y * 100)}%</span>
            <input type="range" min={0} max={95} value={Math.round(crop.y * 100)} onChange={(e) => update({ y: Number(e.target.value) / 100 })} />
          </label>
          <label>
            <span>{t('crop.width')}: {Math.round(crop.w * 100)}%</span>
            <input type="range" min={5} max={100} value={Math.round(crop.w * 100)} onChange={(e) => update({ w: Number(e.target.value) / 100 })} />
          </label>
          <label>
            <span>{t('crop.height')}: {Math.round(crop.h * 100)}%</span>
            <input type="range" min={5} max={100} value={Math.round(crop.h * 100)} onChange={(e) => update({ h: Number(e.target.value) / 100 })} />
          </label>
        </div>
        <div className="memo-actions">
          <Button small onClick={makeSquare}>
            {t('crop.square')}
          </Button>
          <Button small onClick={() => update({ ...FULL_CROP })}>
            {t('crop.reset')}
          </Button>
        </div>
        <p className="dialog__hint">{t('crop.nonDestructiveHint')}</p>
      </div>
    </Dialog>
  )
}
