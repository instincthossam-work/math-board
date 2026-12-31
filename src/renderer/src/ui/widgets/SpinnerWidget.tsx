import { useEffect, useRef, useState } from 'react'
import { Eraser, LoaderPinwheel, Minus, Plus, X } from 'lucide-react'
import { formatFraction, formatPercent } from '../../core/fraction'
import {
  addSegment,
  comparisonRows,
  cycleSegmentColor,
  makeSegment,
  MAX_SEGMENTS,
  MAX_WEIGHT,
  MIN_SEGMENTS,
  MIN_WEIGHT,
  normalizeCounts,
  planSpin,
  recordResult,
  removeSegment,
  renameSegment,
  resultSummary,
  rotationAt,
  sectorAngles,
  setSegmentWeight,
  spinBatch,
  spinnerSectorPath,
  totalTrials,
  winnerAt,
  type Segment
} from '../../core/spinner'
import { makeResultState } from '../../core/resultOverlay'
import { useT, type TFunction } from '../../i18n'
import { publishResult } from '../canvas/bus'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

const SIZE = 216
const CENTRE = SIZE / 2
const RADIUS = SIZE / 2 - 6

/** Label position/rotation at a sector's mid-angle, readable on both sides. */
function labelTransform(mid: number): { x: number; y: number; rotate: number } {
  const r = RADIUS * 0.68
  const degrees = (mid * 180) / Math.PI
  return {
    x: CENTRE + Math.sin(mid) * r,
    y: CENTRE - Math.cos(mid) * r,
    rotate: degrees > 90 && degrees < 270 ? degrees + 180 : degrees
  }
}

function SegmentRow({
  segment,
  index,
  canRemove,
  disabled,
  t,
  onPatch,
  onRemove
}: {
  segment: Segment
  index: number
  canRemove: boolean
  disabled: boolean
  t: TFunction
  onPatch: (next: Segment) => void
  onRemove: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="spinner__segment">
      <button
        type="button"
        className="spinner__swatch"
        style={{ background: segment.color }}
        aria-label={t('spinner.changeColor', { label: segment.label })}
        disabled={disabled}
        onClick={() => onPatch(cycleSegmentColor([segment], 0)[0])}
      />
      <input
        className="spinner__label-input"
        value={draft ?? segment.label}
        aria-label={t('spinner.segmentLabel', { n: index + 1 })}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) onPatch(renameSegment([segment], 0, draft, t('spinner.segmentFallback', { n: index + 1 }))[0])
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      <span className="spinner__stepper" dir="ltr">
        <button
          type="button"
          className="spinner__step-btn"
          aria-label={t('spinner.decreaseWeight', { label: segment.label })}
          disabled={disabled || segment.weight <= MIN_WEIGHT}
          onClick={() => onPatch(setSegmentWeight([segment], 0, segment.weight - 1)[0])}
        >
          <Minus size={13} />
        </button>
        <span className="spinner__weight" aria-label={t('spinner.weight', { label: segment.label, weight: segment.weight })}>
          {segment.weight}
        </span>
        <button
          type="button"
          className="spinner__step-btn"
          aria-label={t('spinner.increaseWeight', { label: segment.label })}
          disabled={disabled || segment.weight >= MAX_WEIGHT}
          onClick={() => onPatch(setSegmentWeight([segment], 0, segment.weight + 1)[0])}
        >
          <Plus size={13} />
        </button>
      </span>
      <button
        type="button"
        className="spinner__remove-btn"
        aria-label={t('spinner.removeSegment', { label: segment.label })}
        disabled={disabled || !canRemove}
        onClick={onRemove}
      >
        <X size={13} />
      </button>
    </div>
  )
}

/**
 * Probability spinner: an editable weighted wheel (2–12 segments) that spins
 * with a decelerating ease and stops under a fixed pointer. Each segment
 * shows its theoretical probability as a simplified fraction and percent,
 * next to the experimental tally, so repeated spins (or an instant batch of
 * ten) show the experimental frequency settling toward theory.
 */
export function SpinnerWidget() {
  const t = useT()
  const [segments, setSegments] = useState<Segment[]>(() => [
    makeSegment(t('spinner.red'), 0),
    makeSegment(t('spinner.blue'), 1),
    makeSegment(t('spinner.green'), 2),
    makeSegment(t('spinner.yellow'), 3)
  ])
  const [counts, setCounts] = useState<number[]>(() => [0, 0, 0, 0])
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [winner, setWinner] = useState<number | null>(null)
  const frame = useRef<number | null>(null)
  const updating = useLiveSeed('spinner', (s) => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    setSpinning(false)
    setSegments(s.segments.map((seg) => ({ ...seg })))
    setCounts([...s.counts])
    setWinner(s.winner)
  })

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    []
  )

  const trials = totalTrials(counts)
  const rows = comparisonRows(segments, counts)
  const sectors = sectorAngles(segments)

  // Clearing the winner also withdraws its badge from the recording.
  const clearWinner = () => {
    setWinner(null)
    publishResult('spinner', null)
  }

  const applySegments = (next: Segment[]) => {
    setSegments(next)
    setCounts((c) => normalizeCounts(next, c))
    clearWinner()
  }

  const spin = () => {
    if (spinning) return
    const plan = planSpin(Math.random, rotation)
    const started = performance.now()
    setSpinning(true)
    clearWinner()
    const tick = (now: number) => {
      const progress = (now - started) / plan.durationMs
      if (progress < 1) {
        setRotation(rotationAt(plan, progress))
        frame.current = requestAnimationFrame(tick)
        return
      }
      setRotation(plan.to)
      const index = winnerAt(segments, plan.to)
      setWinner(index)
      // Publish the landed result so the recorder can burn the winning
      // segment into the lesson file for a limited window.
      publishResult(
        'spinner',
        segments[index]
          ? makeResultState('spinner', segments[index].label, segments[index].color, performance.now())
          : null
      )
      setCounts((c) => recordResult(normalizeCounts(segments, c), index))
      setSpinning(false)
      frame.current = null
    }
    frame.current = requestAnimationFrame(tick)
  }

  const spinTen = () => {
    if (spinning) return
    clearWinner()
    setCounts((c) => spinBatch(segments, c, Math.random, 10))
  }

  return (
    <div className="spinner">
      <div className="spinner__wheel-wrap" dir="ltr">
        <span className="spinner__pointer" aria-hidden="true" />
        <svg
          className="spinner__wheel"
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={t('spinner.wheelLabel', { count: segments.length })}
          style={{ transform: `rotate(${(rotation * 180) / Math.PI}deg)` }}
        >
          {sectors.map((sector) => {
            const segment = segments[sector.index]
            const label = labelTransform(sector.mid)
            return (
              <g key={sector.index}>
                <path d={spinnerSectorPath(CENTRE, CENTRE, RADIUS, sector)} fill={segment.color} className="spinner__sector" />
                <text
                  x={label.x}
                  y={label.y}
                  className="spinner__sector-label"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${label.rotate} ${label.x} ${label.y})`}
                >
                  {segment.label}
                </text>
              </g>
            )
          })}
          <circle cx={CENTRE} cy={CENTRE} r={16} className="spinner__hub" />
        </svg>
      </div>

      <div className="spinner__reading" aria-live="polite">
        {spinning ? (
          <span className="spinner__phrase">{t('spinner.spinning')}</span>
        ) : winner !== null && segments[winner] ? (
          <>
            <span className="spinner__value">{t('spinner.winner', { label: segments[winner].label })}</span>
            <span className="spinner__meta" dir="ltr">
              {resultSummary(segments, counts, winner)}
            </span>
          </>
        ) : (
          <span className="spinner__phrase">{trials > 0 ? t('spinner.trials', { count: trials }) : t('spinner.noResult')}</span>
        )}
      </div>

      <div className="spinner__row">
        <Button small disabled={spinning} onClick={spin}>
          <LoaderPinwheel size={14} /> {t('spinner.spin')}
        </Button>
        <Button small disabled={spinning} onClick={spinTen}>
          {t('spinner.spinTen')}
        </Button>
        <Button
          small
          disabled={spinning || trials === 0}
          onClick={() => {
            setCounts(segments.map(() => 0))
            clearWinner()
          }}
        >
          <Eraser size={14} /> {t('spinner.resetCounts')}
        </Button>
      </div>

      <div className="spinner__segments">
        {segments.map((segment, index) => (
          <SegmentRow
            key={index}
            segment={segment}
            index={index}
            canRemove={segments.length > MIN_SEGMENTS}
            disabled={spinning}
            t={t}
            onPatch={(changed) => applySegments(segments.map((s, i) => (i === index ? changed : s)))}
            onRemove={() => {
              const next = removeSegment(segments, index)
              setSegments(next)
              setCounts((c) => normalizeCounts(next, c.filter((_, i) => i !== index)))
              clearWinner()
            }}
          />
        ))}
      </div>
      <Button
        small
        disabled={spinning || segments.length >= MAX_SEGMENTS}
        onClick={() => applySegments(addSegment(segments, t('spinner.segmentFallback', { n: segments.length + 1 })))}
      >
        <Plus size={14} /> {t('spinner.addSegment')}
      </Button>

      <table className="spinner__table">
        <thead>
          <tr>
            <th scope="col">{t('spinner.segment')}</th>
            <th scope="col">{t('spinner.theoretical')}</th>
            <th scope="col">{t('spinner.count')}</th>
            <th scope="col">{t('spinner.experimental')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.index} className={cx(winner === row.index && 'is-winner')}>
              <td>
                <span className="spinner__dot" style={{ background: segments[row.index].color }} aria-hidden="true" />
                {segments[row.index].label}
              </td>
              <td dir="ltr">
                {formatFraction(row.theoretical)} = {formatPercent(row.theoretical)}
              </td>
              <td dir="ltr">{row.count}</td>
              <td dir="ltr">{trials > 0 ? formatPercent(row.experimental) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Button
        small
        disabled={winner === null}
        onClick={() => {
          if (winner === null) return
          placeLiveResult('spinner', `${t('teach.spinner')}: ${resultSummary(segments, counts, winner)}`, {
            segments,
            counts,
            winner
          })
        }}
      >
        {t(updating ? 'live.updateOnPage' : 'spinner.placeOnPage')}
      </Button>
      <p className="spinner__hint">{t('spinner.hint')}</p>
    </div>
  )
}
