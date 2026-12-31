import { useEffect, useState } from 'react'
import { Eraser, Eye, EyeOff, Minus, Plus, Shuffle } from 'lucide-react'
import {
  addBlock,
  breakApart,
  canAddBlock,
  canBreakApart,
  canRegroup,
  canRemoveBlock,
  countsFromValue,
  EMPTY_COUNTS,
  formatExpanded,
  formatValue,
  higherPlace,
  isCanonical,
  lowerPlace,
  PLACES,
  randomValue,
  regroup,
  regroupAll,
  removeBlock,
  stepValue,
  valueOf,
  type Counts,
  type PlaceKey
} from '../../core/placeValue'
import { makePlaceValueState } from '../../core/placeValueOverlay'
import { useT, type TFunction } from '../../i18n'
import { publishPlaceValue } from '../canvas/bus'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

/** One base-ten block: thousand cube, hundred flat, ten rod or unit cube. */
function Block({ place }: { place: PlaceKey }) {
  return <span className={cx('place-value__block', `place-value__block--${place}`)} aria-hidden="true" />
}

function Column({
  place,
  count,
  counts,
  t,
  onChange
}: {
  place: PlaceKey
  count: number
  counts: Counts
  t: TFunction
  onChange: (next: Counts) => void
}) {
  const name = t(`placeValue.${place}`)
  return (
    <div className="place-value__column">
      <span className="place-value__column-name">{name}</span>
      <div className="place-value__blocks" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <Block key={i} place={place} />
        ))}
      </div>
      <span className={cx('place-value__count', count > 9 && 'is-overflow')} dir="ltr">
        {count}
      </span>
      <div className="place-value__stepper">
        <button
          type="button"
          className="place-value__step-btn"
          aria-label={t('placeValue.removeBlock', { place: name })}
          disabled={!canRemoveBlock(counts, place)}
          onClick={() => onChange(removeBlock(counts, place))}
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          className="place-value__step-btn"
          aria-label={t('placeValue.addBlock', { place: name })}
          disabled={!canAddBlock(counts, place)}
          onClick={() => onChange(addBlock(counts, place))}
        >
          <Plus size={14} />
        </button>
      </div>
      {higherPlace(place) !== null && (
        <button
          type="button"
          className="place-value__trade-btn"
          aria-label={t('placeValue.regroup', { place: name })}
          disabled={!canRegroup(counts, place)}
          onClick={() => onChange(regroup(counts, place))}
        >
          <span dir="ltr">10 → 1</span>
        </button>
      )}
      {lowerPlace(place) !== null && (
        <button
          type="button"
          className="place-value__trade-btn"
          aria-label={t('placeValue.breakApart', { place: name })}
          disabled={!canBreakApart(counts, place)}
          onClick={() => onChange(breakApart(counts, place))}
        >
          <span dir="ltr">1 → 10</span>
        </button>
      )}
    </div>
  )
}

/**
 * Place-value blocks: build a number up to 9,999 from thousand cubes,
 * hundred flats, ten rods and unit cubes. Columns may overflow past nine
 * so regrouping (10 → 1) and breaking apart (1 → 10) can be shown without
 * changing the total; the reading gives standard and expanded form, and a
 * random number can be hidden for "what number is shown?" practice.
 */
export function PlaceValueWidget() {
  const t = useT()
  const [counts, setCounts] = useState<Counts>(() => countsFromValue(3456))
  const [showAnswer, setShowAnswer] = useState(true)
  const updating = useLiveSeed('placevalue', (s) => {
    setCounts({ ...s.counts })
    setShowAnswer(true)
  })

  const value = valueOf(counts)

  // Publish the reading for the lesson recorder on every change: the
  // badge tracks the blocks live and fades 15s after the last change.
  // Hiding the answer (including the random-practice button, which
  // hides it) publishes null at once, so the recording never leaks
  // the number being guessed. No cleanup on unmount: closing the
  // panel must not erase a fresh reading from the recording — its
  // expiry bounds it.
  useEffect(() => {
    publishPlaceValue(makePlaceValueState(counts, showAnswer, performance.now()))
  }, [counts, showAnswer])
  const canonical = isCanonical(counts)
  const phrase = PLACES.filter((p) => counts[p.key] > 0)
    .map((p) => t('placeValue.countOf', { count: counts[p.key], place: t(`placeValue.${p.key}`) }))
    .join(' + ')

  return (
    <div className="place-value">
      <div
        className="place-value__board"
        dir="ltr"
        role="slider"
        tabIndex={0}
        aria-label={t('placeValue.boardLabel', { value: formatValue(value) })}
        aria-valuemin={0}
        aria-valuemax={9999}
        aria-valuenow={value}
        aria-valuetext={formatValue(value)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setCounts((c) => stepValue(c, step))
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setCounts((c) => stepValue(c, -step))
          else if (e.key === 'PageUp') setCounts((c) => stepValue(c, 100))
          else if (e.key === 'PageDown') setCounts((c) => stepValue(c, -100))
          else return
          e.preventDefault()
        }}
      >
        {PLACES.map((place) => (
          <Column key={place.key} place={place.key} count={counts[place.key]} counts={counts} t={t} onChange={setCounts} />
        ))}
      </div>

      <div className="place-value__reading" aria-live="polite">
        {showAnswer ? (
          <>
            <span className="place-value__value" dir="ltr">
              {formatValue(value)}
            </span>
            <span className="place-value__meta" dir="ltr">
              {t('placeValue.expandedForm')}: {formatExpanded(value)}
            </span>
            {phrase && <span className="place-value__meta">{phrase}</span>}
          </>
        ) : (
          <span className="place-value__phrase">{t('placeValue.whatNumber')}</span>
        )}
      </div>

      {!canonical && (
        <div className="place-value__row">
          <span className="place-value__needs-regroup">{t('placeValue.needsRegroup')}</span>
          <Button small onClick={() => setCounts((c) => regroupAll(c))}>
            {t('placeValue.regroupAll')}
          </Button>
        </div>
      )}

      <div className="place-value__row">
        <Button
          small
          onClick={() => {
            setCounts(countsFromValue(randomValue(Math.random)))
            setShowAnswer(false)
          }}
        >
          <Shuffle size={14} /> {t('placeValue.random')}
        </Button>
        <Button small onClick={() => setShowAnswer((v) => !v)}>
          {showAnswer ? <EyeOff size={14} /> : <Eye size={14} />} {t(showAnswer ? 'placeValue.hideAnswer' : 'placeValue.showAnswer')}
        </Button>
        <Button small onClick={() => setCounts({ ...EMPTY_COUNTS })}>
          <Eraser size={14} /> {t('placeValue.clear')}
        </Button>
      </div>

      <Button
        small
        onClick={() => {
          placeLiveResult('placevalue', `${formatValue(value)} = ${formatExpanded(value)}`, { counts })
        }}
      >
        {t(updating ? 'live.updateOnPage' : 'placeValue.placeOnPage')}
      </Button>
      <p className="place-value__hint">{t('placeValue.hint')}</p>
    </div>
  )
}
