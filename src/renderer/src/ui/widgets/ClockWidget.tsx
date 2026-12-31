import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Shuffle } from 'lucide-react'
import {
  addMinutes,
  dragHourHand,
  dragMinuteHand,
  formatDigital,
  handAngles,
  handForGrab,
  randomTime,
  snapMinutes,
  timePhrase,
  SNAP_OPTIONS,
  type SnapMinutes
} from '../../core/clock'
import { makeClockState } from '../../core/clockOverlay'
import { useT } from '../../i18n'
import { publishClock } from '../canvas/bus'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

const SIZE = 232
const CENTRE = SIZE / 2
const RADIUS = SIZE / 2 - 6

/** Point at `angle` (radians clockwise from 12) and `r` from the centre. */
function polar(angle: number, r: number): { x: number; y: number } {
  return { x: CENTRE + Math.sin(angle) * r, y: CENTRE - Math.cos(angle) * r }
}

/**
 * Interactive teaching clock: drag either hand (the hour carries when the
 * minute hand crosses 12), step by minutes/hours, snap to 1/5/15, hide the
 * digital reading for "what time is it?" practice, or roll a random time.
 */
export function ClockWidget() {
  const t = useT()
  const [minutes, setMinutes] = useState(10 * 60 + 10)
  const [snap, setSnap] = useState<SnapMinutes>(5)
  const [showDigital, setShowDigital] = useState(true)
  const updating = useLiveSeed('clock', (s) => setMinutes(s.minutes))
  const dragHand = useRef<'hour' | 'minute' | null>(null)
  const faceRef = useRef<SVGSVGElement>(null)

  const angles = handAngles(minutes)
  const phrase = timePhrase(minutes)
  const phraseText =
    phrase.kind === 'oclock'
      ? t('clock.oclock', { h: phrase.hour })
      : phrase.kind === 'half'
        ? t('clock.half', { h: phrase.hour })
        : phrase.kind === 'past'
          ? t('clock.past', { h: phrase.hour, m: phrase.minutes })
          : t('clock.to', { h: phrase.hour, m: phrase.minutes })

  // Publish the reading for the lesson recorder on every change: the
  // badge tracks the hands live and fades 15s after the last change.
  // While the reading is hidden for "what time is it?" practice this
  // publishes null — the recording must never leak the answer, and
  // hiding (including the random-time button, which hides as it
  // rolls) withdraws a fresh badge at once. No cleanup on unmount:
  // closing the panel must not erase a fresh shown reading from the
  // recording — its expiry bounds it — and a hidden reading has
  // already published null. The phrase is a dependency so a language
  // switch while the panel is open republishes in the new language.
  useEffect(() => {
    publishClock(makeClockState(minutes, showDigital, phraseText, performance.now()))
  }, [minutes, showDigital, phraseText])

  const applyPointer = (e: React.PointerEvent, hand: 'hour' | 'minute') => {
    const rect = faceRef.current?.getBoundingClientRect()
    if (!rect) return
    const dx = e.clientX - (rect.left + rect.width / 2)
    const dy = e.clientY - (rect.top + rect.height / 2)
    const angle = Math.atan2(dx, -dy)
    setMinutes((cur) => (hand === 'minute' ? dragMinuteHand(cur, angle, snap) : dragHourHand(angle, snap)))
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const rect = faceRef.current?.getBoundingClientRect()
    if (!rect) return
    const dx = e.clientX - (rect.left + rect.width / 2)
    const dy = e.clientY - (rect.top + rect.height / 2)
    const hand = handForGrab(Math.hypot(dx, dy) / (rect.width / 2))
    dragHand.current = hand
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    applyPointer(e, hand)
  }

  const step = (delta: number) => setMinutes((cur) => addMinutes(cur, delta))

  return (
    <div className="clock">
      <svg
        ref={faceRef}
        className="clock__face"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label={t('clock.faceLabel', { time: formatDigital(minutes) })}
        aria-valuemin={0}
        aria-valuemax={719}
        aria-valuenow={minutes}
        aria-valuetext={formatDigital(minutes)}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => dragHand.current && applyPointer(e, dragHand.current)}
        onPointerUp={() => (dragHand.current = null)}
        onPointerCancel={() => (dragHand.current = null)}
        onKeyDown={(e) => {
          const big = e.shiftKey ? 60 : 5
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') step(e.altKey ? 1 : big)
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') step(e.altKey ? -1 : -big)
          else return
          e.preventDefault()
        }}
      >
        <circle className="clock__rim" cx={CENTRE} cy={CENTRE} r={RADIUS} />
        {Array.from({ length: 60 }, (_, i) => {
          const a = (i / 60) * Math.PI * 2
          const major = i % 5 === 0
          const p1 = polar(a, RADIUS - (major ? 12 : 6))
          const p2 = polar(a, RADIUS - 2)
          return <line key={i} className={cx('clock__tick', major && 'is-major')} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />
        })}
        {Array.from({ length: 12 }, (_, i) => {
          const p = polar(((i + 1) / 12) * Math.PI * 2, RADIUS - 26)
          return (
            <text key={i} className="clock__numeral" x={p.x} y={p.y}>
              {i + 1}
            </text>
          )
        })}
        {(['hour', 'minute'] as const).map((hand) => {
          const tip = polar(angles[hand], hand === 'hour' ? RADIUS * 0.52 : RADIUS * 0.78)
          const tail = polar(angles[hand] + Math.PI, 14)
          return <line key={hand} className={cx('clock__hand', `is-${hand}`)} x1={tail.x} y1={tail.y} x2={tip.x} y2={tip.y} />
        })}
        <circle className="clock__pin" cx={CENTRE} cy={CENTRE} r={6} />
      </svg>

      <div className="clock__reading" aria-live="polite">
        {showDigital ? (
          <>
            <span className="clock__digital" dir="ltr">
              {formatDigital(minutes)}
            </span>
            <span className="clock__phrase">{phraseText}</span>
          </>
        ) : (
          <span className="clock__phrase">{t('clock.whatTime')}</span>
        )}
      </div>

      <div className="clock__steps">
        <Button small aria-label={t('clock.minusHour')} onClick={() => step(-60)}>
          −1h
        </Button>
        <Button small aria-label={t('clock.minusFive')} onClick={() => step(-5)}>
          −5m
        </Button>
        <Button small aria-label={t('clock.plusFive')} onClick={() => step(5)}>
          +5m
        </Button>
        <Button small aria-label={t('clock.plusHour')} onClick={() => step(60)}>
          +1h
        </Button>
      </div>

      <div className="clock__row">
        <span className="clock__snap-label" id="clock-snap-label">
          {t('clock.snap')}
        </span>
        <div className="clock__snap" role="group" aria-labelledby="clock-snap-label">
          {SNAP_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={cx('clock__snap-btn', snap === option && 'is-active')}
              aria-pressed={snap === option}
              onClick={() => {
                setSnap(option)
                setMinutes((cur) => snapMinutes(cur, option))
              }}
            >
              {t('clock.snapMinutes', { n: option })}
            </button>
          ))}
        </div>
      </div>

      <div className="clock__row">
        <Button
          small
          onClick={() => {
            setMinutes(randomTime(Math.random, snap))
            setShowDigital(false)
          }}
        >
          <Shuffle size={14} /> {t('clock.random')}
        </Button>
        <Button small onClick={() => setShowDigital((v) => !v)}>
          {showDigital ? <EyeOff size={14} /> : <Eye size={14} />} {t(showDigital ? 'clock.hideDigital' : 'clock.showDigital')}
        </Button>
      </div>

      <Button
        small
        onClick={() => {
          placeLiveResult('clock', `${formatDigital(minutes)} — ${phraseText}`, { minutes })
        }}
      >
        {t(updating ? 'live.updateOnPage' : 'clock.placeOnPage')}
      </Button>
      <p className="clock__hint">{t('clock.hint')}</p>
    </div>
  )
}
