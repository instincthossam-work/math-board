import { useEffect, useState } from 'react'
import { ArrowLeftRight, Eraser, Plus, X } from 'lucide-react'
import {
  addWeight,
  clearPan,
  EMPTY_BALANCE,
  MAX_WEIGHTS_PER_PAN,
  parseWeightInput,
  PRESET_WEIGHTS,
  readBalance,
  removeWeightAt,
  resultSummary,
  scaleGeometry,
  swapPans,
  type BalanceState,
  type PanSide
} from '../../core/balance'
import { makeBalanceState } from '../../core/balanceOverlay'
import { formatNumber } from '../../core/statistics'
import { publishBalance } from '../canvas/bus'
import { useT } from '../../i18n'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

const EXAMPLE: BalanceState = { left: [5, 3], right: [10] }
const PIVOT = { x: 160, y: 54 }
const HALF_BEAM = 118
const HANGER = 46
const PAN_HALF = 48

/** Weight blocks stacked in rows of four above the pan bowl. */
function PanWeights({ weights }: { weights: number[] }) {
  return (
    <>
      {weights.map((weight, i) => {
        const row = Math.floor(i / 4)
        const col = i % 4
        const inRow = Math.min(4, weights.length - row * 4)
        const x = (col - (inRow - 1) / 2) * 23
        const y = -6 - row * 19
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <rect x={-10.5} y={-16} width={21} height={16} rx={3} className="balance__weight" />
            <text y={-4.5} textAnchor="middle" className="balance__weight-label">
              {formatNumber(weight)}
            </text>
          </g>
        )
      })}
    </>
  )
}

function Pan({ weights, centre, heavier }: { weights: number[]; centre: { x: number; y: number }; heavier: boolean }) {
  return (
    <g className="balance__pan" style={{ transform: `translate(${centre.x}px, ${centre.y}px)` }}>
      <line x1={0} y1={-HANGER} x2={-PAN_HALF + 4} y2={2} className="balance__hanger" />
      <line x1={0} y1={-HANGER} x2={PAN_HALF - 4} y2={2} className="balance__hanger" />
      <PanWeights weights={weights} />
      <path
        d={`M ${-PAN_HALF} 0 A ${PAN_HALF} 26 0 0 0 ${PAN_HALF} 0 Z`}
        className={cx('balance__bowl', heavier && 'is-heavier')}
      />
    </g>
  )
}

/**
 * Balance scale: add preset or custom weights (Arabic digits work) to either
 * pan and watch the beam tilt toward the heavier side, with totals, the
 * amount needed to balance, a hide-the-totals guessing mode, and the result
 * placeable on the page as an equation.
 */
export function BalanceWidget() {
  const t = useT()
  const [state, setState] = useState<BalanceState>(EXAMPLE)
  const [custom, setCustom] = useState('')
  const [customError, setCustomError] = useState(false)
  const [hideTotals, setHideTotals] = useState(false)
  const updating = useLiveSeed('balance', (s) => {
    setState({ left: [...s.left], right: [...s.right] })
    setCustomError(false)
  })

  // Publish the reading for the lesson recorder on every change: the
  // badge tracks the pans live and fades 15s after the last change.
  // Hiding the totals (or emptying the scale) publishes null at once,
  // so the recording never leaks the guessing exercise's answer. No
  // cleanup on unmount: closing the panel must not erase a fresh
  // reading from the recording — its expiry bounds it.
  useEffect(() => {
    publishBalance(makeBalanceState(state, hideTotals, performance.now()))
  }, [state, hideTotals])

  const reading = readBalance(state)
  const geometry = scaleGeometry(reading.tiltDegrees, PIVOT, HALF_BEAM, HANGER)
  const sideLabel = (side: PanSide) => t(side === 'left' ? 'balance.left' : 'balance.right')
  const lighter: PanSide | null =
    reading.heavier === 'balanced' ? null : reading.heavier === 'left' ? 'right' : 'left'
  const sign = reading.heavier === 'balanced' ? '=' : reading.heavier === 'right' ? '<' : '>'

  const addCustom = (side: PanSide) => {
    const weight = parseWeightInput(custom)
    if (weight === null) {
      setCustomError(true)
      return
    }
    setCustomError(false)
    setState((s) => addWeight(s, side, weight))
  }

  const labels = {
    balanced: t('balance.balanced'),
    leftHeavier: t('balance.leftHeavier'),
    rightHeavier: t('balance.rightHeavier'),
    by: t('balance.by')
  }

  const panControls = (side: PanSide) => {
    const weights = state[side]
    const total = side === 'left' ? reading.leftTotal : reading.rightTotal
    return (
      <div className="balance__pan-controls">
        <p className="balance__pan-title">
          {sideLabel(side)} · {t('balance.total')}{' '}
          <span dir="ltr">{hideTotals ? '?' : formatNumber(total)}</span>
        </p>
        <div className="balance__presets" dir="ltr">
          {PRESET_WEIGHTS.map((weight) => (
            <button
              key={weight}
              type="button"
              className="balance__preset"
              disabled={weights.length >= MAX_WEIGHTS_PER_PAN}
              aria-label={t('balance.addWeightTo', { weight: formatNumber(weight), side: sideLabel(side) })}
              onClick={() => setState((s) => addWeight(s, side, weight))}
            >
              <Plus size={11} /> {weight}
            </button>
          ))}
          <button
            type="button"
            className="balance__preset"
            disabled={weights.length === 0}
            aria-label={t('balance.clearPan', { side: sideLabel(side) })}
            onClick={() => setState((s) => clearPan(s, side))}
          >
            <Eraser size={12} />
          </button>
        </div>
        {weights.length > 0 ? (
          <div className="balance__chips" dir="ltr">
            {weights.map((weight, index) => (
              <span key={index} className="balance__chip">
                {formatNumber(weight)}
                <button
                  type="button"
                  className="balance__chip-remove"
                  aria-label={t('balance.removeWeight', { weight: formatNumber(weight), side: sideLabel(side) })}
                  onClick={() => setState((s) => removeWeightAt(s, side, index))}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="balance__pan-empty">{t('balance.empty')}</p>
        )}
        {weights.length >= MAX_WEIGHTS_PER_PAN && (
          <p className="balance__warning" role="alert">
            {t('balance.panFull', { max: MAX_WEIGHTS_PER_PAN })}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="balance">
      <svg
        className="balance__scale"
        viewBox="0 0 320 196"
        role="img"
        aria-label={t('balance.scaleLabel', {
          left: formatNumber(reading.leftTotal),
          right: formatNumber(reading.rightTotal)
        })}
      >
        <polygon points="160,62 138,168 182,168" className="balance__stand" />
        <rect x={116} y={168} width={88} height={8} rx={3} className="balance__base" />
        {[-14, -7, 0, 7, 14].map((deg) => {
          const rad = ((deg + 90) * Math.PI) / 180
          const x1 = PIVOT.x + 30 * Math.cos(rad)
          const y1 = PIVOT.y + 30 * Math.sin(rad)
          const x2 = PIVOT.x + (deg === 0 ? 40 : 36) * Math.cos(rad)
          const y2 = PIVOT.y + (deg === 0 ? 40 : 36) * Math.sin(rad)
          return <line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} className="balance__tick" />
        })}
        <g
          className="balance__beam"
          style={{ transform: `rotate(${reading.tiltDegrees}deg)`, transformOrigin: `${PIVOT.x}px ${PIVOT.y}px` }}
        >
          <line x1={PIVOT.x - HALF_BEAM} y1={PIVOT.y} x2={PIVOT.x + HALF_BEAM} y2={PIVOT.y} className="balance__beam-bar" />
          <circle cx={PIVOT.x - HALF_BEAM} cy={PIVOT.y} r={4} className="balance__knob" />
          <circle cx={PIVOT.x + HALF_BEAM} cy={PIVOT.y} r={4} className="balance__knob" />
          <line x1={PIVOT.x} y1={PIVOT.y} x2={PIVOT.x} y2={PIVOT.y + 34} className="balance__needle" />
        </g>
        <circle cx={PIVOT.x} cy={PIVOT.y} r={6} className="balance__pivot" />
        <Pan weights={state.left} centre={geometry.leftPan} heavier={reading.heavier === 'left'} />
        <Pan weights={state.right} centre={geometry.rightPan} heavier={reading.heavier === 'right'} />
      </svg>

      <p className={cx('balance__status', reading.heavier === 'balanced' && 'is-balanced')} role="status">
        {hideTotals
          ? t('balance.hidden')
          : reading.heavier === 'balanced'
            ? t('balance.balanced')
            : `${reading.heavier === 'left' ? labels.leftHeavier : labels.rightHeavier} ${labels.by} ${formatNumber(reading.neededToBalance)}`}
      </p>
      <p className="balance__equation" dir="ltr">
        {hideTotals ? '? ? ?' : `${formatNumber(reading.leftTotal)} ${sign} ${formatNumber(reading.rightTotal)}`}
      </p>
      {!hideTotals && lighter && (
        <p className="balance__needed">
          {t('balance.needed', { amount: formatNumber(reading.neededToBalance), side: sideLabel(lighter) })}
        </p>
      )}

      <div className="balance__pans">
        {panControls('left')}
        {panControls('right')}
      </div>

      <div className="balance__row">
        <label className="balance__custom-label" htmlFor="balance-custom">
          {t('balance.customWeight')}
        </label>
        <input
          id="balance-custom"
          className="balance__custom"
          dir="ltr"
          inputMode="decimal"
          value={custom}
          placeholder={t('balance.customPlaceholder')}
          onChange={(e) => {
            setCustom(e.target.value)
            setCustomError(false)
          }}
        />
        <Button small onClick={() => addCustom('left')}>
          {t('balance.addTo', { side: sideLabel('left') })}
        </Button>
        <Button small onClick={() => addCustom('right')}>
          {t('balance.addTo', { side: sideLabel('right') })}
        </Button>
      </div>
      {customError && (
        <p className="balance__warning" role="alert">
          {t('balance.invalidWeight')}
        </p>
      )}

      <div className="balance__row">
        <Button small onClick={() => setState((s) => swapPans(s))}>
          <ArrowLeftRight size={14} /> {t('balance.swap')}
        </Button>
        <Button small disabled={state.left.length + state.right.length === 0} onClick={() => setState(EMPTY_BALANCE)}>
          <Eraser size={14} /> {t('balance.clearAll')}
        </Button>
        <Button small onClick={() => setState(EXAMPLE)}>
          {t('balance.example')}
        </Button>
        <label className="balance__hide">
          <input type="checkbox" checked={hideTotals} onChange={(e) => setHideTotals(e.target.checked)} />
          {t('balance.hideTotals')}
        </label>
      </div>

      <Button
        small
        onClick={() => {
          placeLiveResult('balance', `${t('teach.balance')}: ${resultSummary(state, labels)}`, state)
        }}
      >
        {t(updating ? 'live.updateOnPage' : 'balance.placeOnPage')}
      </Button>
      <p className="balance__hint">{t('balance.hint')}</p>
    </div>
  )
}
