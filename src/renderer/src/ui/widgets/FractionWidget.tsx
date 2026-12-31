import { useEffect, useState } from 'react'
import { Eye, EyeOff, Minus, Plus, Shuffle } from 'lucide-react'
import {
  add,
  clampFraction,
  compare,
  equivalents,
  formatDecimal,
  formatFraction,
  formatPercent,
  isSimplified,
  MAX_DENOMINATOR,
  MIN_DENOMINATOR,
  randomFraction,
  sectorPath,
  shadeUpTo,
  simplify,
  stepDenominator,
  stepNumerator,
  subtract,
  type Fraction
} from '../../core/fraction'
import { makeFractionState } from '../../core/fractionOverlay'
import { publishFraction } from '../canvas/bus'
import { useT } from '../../i18n'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

const SIZE = 196
const CENTRE = SIZE / 2
const RADIUS = SIZE / 2 - 4

type Operation = 'add' | 'subtract' | 'compare'

/** Compact − value + stepper for one part of a fraction. */
function Stepper({
  label,
  value,
  decreaseLabel,
  increaseLabel,
  canDecrease,
  canIncrease,
  onStep
}: {
  label: string
  value: number
  decreaseLabel: string
  increaseLabel: string
  canDecrease: boolean
  canIncrease: boolean
  onStep: (delta: number) => void
}) {
  return (
    <div className="fraction__stepper">
      <span className="fraction__stepper-label">{label}</span>
      <button type="button" className="fraction__step-btn" aria-label={decreaseLabel} disabled={!canDecrease} onClick={() => onStep(-1)}>
        <Minus size={14} />
      </button>
      <span className="fraction__stepper-value" dir="ltr">
        {value}
      </span>
      <button type="button" className="fraction__step-btn" aria-label={increaseLabel} disabled={!canIncrease} onClick={() => onStep(1)}>
        <Plus size={14} />
      </button>
    </div>
  )
}

/**
 * Interactive fractions: tap equal parts of a circle or bar to shade them,
 * step numerator/denominator (the shaded proportion is kept), read the
 * simplest form, percent and decimal, jump to an equivalent fraction, add,
 * subtract or compare with a second fraction, or hide the reading for
 * "what fraction is shaded?" practice.
 */
export function FractionWidget() {
  const t = useT()
  const [fraction, setFraction] = useState<Fraction>({ num: 3, den: 4 })
  const [second, setSecond] = useState<Fraction>({ num: 1, den: 4 })
  const [operation, setOperation] = useState<Operation | null>(null)
  const [showAnswer, setShowAnswer] = useState(true)
  const updating = useLiveSeed('fraction', (s) => {
    setFraction(s.fraction)
    setSecond(s.second)
    setOperation(s.operation)
  })

  const { num, den } = fraction
  const simplest = simplify(fraction)
  const equivalentList = equivalents(fraction).slice(0, 8)
  const comparison = compare(fraction, second)
  const resultText =
    operation === 'add'
      ? `${formatFraction(fraction)} + ${formatFraction(second)} = ${formatFraction(add(fraction, second))}`
      : operation === 'subtract'
        ? `${formatFraction(fraction)} − ${formatFraction(second)} = ${formatFraction(subtract(fraction, second))}`
        : operation === 'compare'
          ? t(comparison > 0 ? 'fraction.greater' : comparison < 0 ? 'fraction.less' : 'fraction.equal', {
              a: formatFraction(fraction),
              b: formatFraction(second)
            })
          : null

  // Publish the reading for the lesson recorder on every change: the
  // badge tracks the shading live and fades 15s after the last change.
  // Hiding the answer (including the random-practice button, which
  // hides it) publishes null at once, so the recording never leaks the
  // fraction being guessed — not even through an operation result.
  // The second fraction only republishes while an operation is showing
  // it; stepping it behind a plain reading must not refresh the badge.
  // No cleanup on unmount: closing the panel must not erase a fresh
  // reading from the recording — its expiry bounds it.
  const secondKey = operation ? `${second.num}/${second.den}` : ''
  useEffect(() => {
    publishFraction(makeFractionState(fraction, second, operation, showAnswer, performance.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fraction, operation, secondKey, showAnswer])

  const parts = Array.from({ length: den }, (_, i) => i)

  return (
    <div className="fraction">
      <svg
        className="fraction__circle"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label={t('fraction.circleLabel', { num, den })}
        aria-valuemin={0}
        aria-valuemax={den}
        aria-valuenow={num}
        aria-valuetext={formatFraction(fraction)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            setFraction((f) => (e.shiftKey ? stepDenominator(f, 1) : stepNumerator(f, 1)))
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            setFraction((f) => (e.shiftKey ? stepDenominator(f, -1) : stepNumerator(f, -1)))
          } else return
          e.preventDefault()
        }}
      >
        {parts.map((part) => (
          <path
            key={part}
            className={cx('fraction__sector', part < num && 'is-shaded')}
            d={sectorPath(CENTRE, CENTRE, RADIUS, part, den)}
            onClick={() => setFraction((f) => shadeUpTo(f, part))}
          >
            <title>{t('fraction.shadePart', { part: part + 1, den })}</title>
          </path>
        ))}
      </svg>

      <div className="fraction__bar" dir="ltr">
        {parts.map((part) => (
          <button
            key={part}
            type="button"
            className={cx('fraction__bar-part', part < num && 'is-shaded')}
            aria-label={t('fraction.shadePart', { part: part + 1, den })}
            aria-pressed={part < num}
            onClick={() => setFraction((f) => shadeUpTo(f, part))}
          />
        ))}
      </div>

      <div className="fraction__reading" aria-live="polite">
        {showAnswer ? (
          <>
            <span className="fraction__stack" dir="ltr" aria-hidden="true">
              <span>{num}</span>
              <span className="fraction__stack-line" />
              <span>{den}</span>
            </span>
            <span className="fraction__reading-text">
              <span className="fraction__phrase">{t('fraction.phrase', { n: num, d: den })}</span>
              <span className="fraction__meta" dir="ltr">
                {isSimplified(fraction)
                  ? t('fraction.alreadySimplest')
                  : t('fraction.simplified', { fraction: formatFraction(simplest) })}{' '}
                · {formatPercent(fraction)} · {formatDecimal(fraction)}
              </span>
            </span>
          </>
        ) : (
          <span className="fraction__phrase">{t('fraction.whatFraction')}</span>
        )}
      </div>

      <div className="fraction__row">
        <Stepper
          label={t('fraction.numerator')}
          value={num}
          decreaseLabel={t('fraction.decreaseNumerator')}
          increaseLabel={t('fraction.increaseNumerator')}
          canDecrease={num > 0}
          canIncrease={num < den}
          onStep={(delta) => setFraction((f) => stepNumerator(f, delta))}
        />
        <Stepper
          label={t('fraction.denominator')}
          value={den}
          decreaseLabel={t('fraction.decreaseDenominator')}
          increaseLabel={t('fraction.increaseDenominator')}
          canDecrease={den > MIN_DENOMINATOR}
          canIncrease={den < MAX_DENOMINATOR}
          onStep={(delta) => setFraction((f) => stepDenominator(f, delta))}
        />
      </div>

      {equivalentList.length > 0 && (
        <div className="fraction__equivalents">
          <span className="fraction__equivalents-label">{t('fraction.equivalents')}</span>
          <div className="fraction__chips" dir="ltr">
            {equivalentList.map((eq) => (
              <button
                key={`${eq.num}/${eq.den}`}
                type="button"
                className="fraction__chip"
                disabled={eq.den > MAX_DENOMINATOR}
                onClick={() => setFraction(clampFraction(eq.num, eq.den))}
              >
                {formatFraction(eq)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="fraction__second">
        <span className="fraction__second-label">
          {t('fraction.secondFraction')}{' '}
          <span dir="ltr" className="fraction__second-value">
            {formatFraction(second)}
          </span>
        </span>
        <div className="fraction__row">
          <Stepper
            label={t('fraction.numerator')}
            value={second.num}
            decreaseLabel={t('fraction.decreaseNumerator')}
            increaseLabel={t('fraction.increaseNumerator')}
            canDecrease={second.num > 0}
            canIncrease={second.num < second.den}
            onStep={(delta) => setSecond((f) => stepNumerator(f, delta))}
          />
          <Stepper
            label={t('fraction.denominator')}
            value={second.den}
            decreaseLabel={t('fraction.decreaseDenominator')}
            increaseLabel={t('fraction.increaseDenominator')}
            canDecrease={second.den > MIN_DENOMINATOR}
            canIncrease={second.den < MAX_DENOMINATOR}
            onStep={(delta) => setSecond((f) => stepDenominator(f, delta))}
          />
        </div>
        <div className="fraction__row" role="group" aria-label={t('fraction.secondFraction')}>
          {(
            [
              ['add', t('fraction.add')],
              ['subtract', t('fraction.subtract')],
              ['compare', t('fraction.compare')]
            ] as [Operation, string][]
          ).map(([op, label]) => (
            <button
              key={op}
              type="button"
              className={cx('fraction__op-btn', operation === op && 'is-active')}
              aria-pressed={operation === op}
              onClick={() => setOperation((cur) => (cur === op ? null : op))}
            >
              {label}
            </button>
          ))}
        </div>
        {resultText && (
          <p className="fraction__result" dir="ltr" aria-live="polite">
            {resultText}
          </p>
        )}
      </div>

      <div className="fraction__row">
        <Button
          small
          onClick={() => {
            setFraction(randomFraction(Math.random))
            setShowAnswer(false)
          }}
        >
          <Shuffle size={14} /> {t('fraction.random')}
        </Button>
        <Button small onClick={() => setShowAnswer((v) => !v)}>
          {showAnswer ? <EyeOff size={14} /> : <Eye size={14} />} {t(showAnswer ? 'fraction.hideAnswer' : 'fraction.showAnswer')}
        </Button>
      </div>

      <Button
        small
        onClick={() => {
          placeLiveResult('fraction', resultText ?? `${formatFraction(fraction)} — ${t('fraction.phrase', { n: num, d: den })}`, { fraction, second, operation })
        }}
      >
        {t(updating ? 'live.updateOnPage' : 'fraction.placeOnPage')}
      </Button>
      <p className="fraction__hint">{t('fraction.hint')}</p>
    </div>
  )
}
