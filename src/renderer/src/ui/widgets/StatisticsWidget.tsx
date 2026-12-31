import { useEffect, useMemo, useState } from 'react'
import { Eraser, Minus, Plus, X } from 'lucide-react'
import {
  addValue,
  chartModel,
  formatDataInput,
  formatNumber,
  MAX_VALUES,
  normalizeValue,
  parseDataInput,
  removeValueAt,
  resultSummary,
  sortedValues,
  summarize
} from '../../core/statistics'
import { makeStatisticsState } from '../../core/statisticsOverlay'
import { useT } from '../../i18n'
import { publishStatistics } from '../canvas/bus'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { Button, cx } from '../primitives'

const EXAMPLE = [3, 5, 5, 7, 8, 5]
const CHART_HEIGHT = 148
const BASELINE = 118
const BAR_AREA = 96

/**
 * Statistics: type a data set (commas, spaces, Arabic digits all work) and
 * read mean, median, mode and range off cards plus a frequency bar chart
 * with mean/median markers, so the class sees where each measure falls
 * among the values. Values can also be added one at a time with a stepper
 * and removed from their chips.
 */
export function StatisticsWidget() {
  const t = useT()
  const [values, setValues] = useState<number[]>(EXAMPLE)
  const [text, setText] = useState(() => formatDataInput(EXAMPLE))
  const [draft, setDraft] = useState(5)

  const parsed = useMemo(() => parseDataInput(text), [text])
  const summary = summarize(values)
  const chart = chartModel(values)
  const sorted = sortedValues(values)

  const applyValues = (next: number[]) => {
    setValues(next)
    setText(formatDataInput(next))
  }

  const updating = useLiveSeed('statistics', (s) => applyValues([...s.values]))

  const onText = (next: string) => {
    setText(next)
    setValues(parseDataInput(next).values)
  }

  const labels = {
    count: t('stats.count'),
    mean: t('stats.mean'),
    median: t('stats.median'),
    mode: t('stats.mode'),
    noMode: t('stats.noMode'),
    range: t('stats.range')
  }

  // Publish the summary for the lesson recorder on every change: the
  // badge tracks the data live and fades 15s after the last change.
  // Statistics has no hide-the-answer exercise, so nothing is
  // withheld; an empty data set publishes null, withdrawing the badge
  // at once. No cleanup on unmount: closing the panel must not erase
  // a fresh reading from the recording — its expiry bounds it. The
  // localised labels are dependencies so a language switch while the
  // panel is open republishes the badge in the new language.
  useEffect(() => {
    publishStatistics(makeStatisticsState(values, labels, performance.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, labels.count, labels.mean, labels.median, labels.mode, labels.noMode, labels.range])

  const slot = 36
  const chartWidth = Math.max(280, chart.bars.length * slot)

  const cards: { key: string; label: string; value: string }[] = summary
    ? [
        { key: 'count', label: t('stats.count'), value: String(summary.count) },
        { key: 'sum', label: t('stats.sum'), value: formatNumber(summary.sum) },
        { key: 'mean', label: t('stats.mean'), value: formatNumber(summary.mean) },
        { key: 'median', label: t('stats.median'), value: formatNumber(summary.median) },
        {
          key: 'mode',
          label: t('stats.mode'),
          value: summary.modes.length > 0 ? summary.modes.map(formatNumber).join(', ') : t('stats.noMode')
        },
        { key: 'range', label: t('stats.range'), value: formatNumber(summary.range) },
        { key: 'min', label: t('stats.min'), value: formatNumber(summary.min) },
        { key: 'max', label: t('stats.max'), value: formatNumber(summary.max) }
      ]
    : []

  return (
    <div className="stats">
      <label className="stats__label" htmlFor="stats-data">
        {t('stats.dataLabel')}
      </label>
      <textarea
        id="stats-data"
        className="stats__input"
        dir="ltr"
        rows={2}
        value={text}
        placeholder={t('stats.placeholder')}
        onChange={(e) => onText(e.target.value)}
      />
      {parsed.invalid.length > 0 && (
        <p className="stats__warning" role="alert">
          {t('stats.invalid', { tokens: parsed.invalid.join('، ') })}
        </p>
      )}
      {parsed.truncated && (
        <p className="stats__warning" role="alert">
          {t('stats.truncated', { max: MAX_VALUES })}
        </p>
      )}

      <div className="stats__row">
        <span className="stats__stepper" dir="ltr">
          <button
            type="button"
            className="stats__step-btn"
            aria-label={t('stats.decrease')}
            onClick={() => setDraft((d) => normalizeValue(d - 1))}
          >
            <Minus size={13} />
          </button>
          <input
            className="stats__draft"
            dir="ltr"
            inputMode="decimal"
            aria-label={t('stats.newValue')}
            value={draft}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (Number.isFinite(n)) setDraft(normalizeValue(n))
              else if (e.target.value === '' || e.target.value === '-') setDraft(0)
            }}
          />
          <button
            type="button"
            className="stats__step-btn"
            aria-label={t('stats.increase')}
            onClick={() => setDraft((d) => normalizeValue(d + 1))}
          >
            <Plus size={13} />
          </button>
        </span>
        <Button small disabled={values.length >= MAX_VALUES} onClick={() => applyValues(addValue(values, draft))}>
          <Plus size={14} /> {t('stats.addValue')}
        </Button>
        <Button small disabled={values.length === 0} onClick={() => applyValues([])}>
          <Eraser size={14} /> {t('stats.clear')}
        </Button>
        <Button small onClick={() => applyValues(EXAMPLE)}>
          {t('stats.example')}
        </Button>
      </div>

      {values.length > 0 && (
        <div className="stats__chips" dir="ltr">
          {values.map((value, index) => (
            <span key={index} className="stats__chip">
              {formatNumber(value)}
              <button
                type="button"
                className="stats__chip-remove"
                aria-label={t('stats.removeValue', { value: formatNumber(value) })}
                onClick={() => applyValues(removeValueAt(values, index))}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {summary ? (
        <>
          <p className="stats__sorted">
            {t('stats.sorted')}: <span dir="ltr">{formatDataInput(sorted)}</span>
          </p>
          <div className="stats__cards">
            {cards.map((card) => (
              <div key={card.key} className={cx('stats__card', (card.key === 'mean' || card.key === 'median' || card.key === 'mode') && 'is-key')}>
                <span className="stats__card-label">{card.label}</span>
                <span className="stats__card-value" dir="ltr">
                  {card.value}
                </span>
              </div>
            ))}
          </div>

          <div className="stats__chart-wrap" dir="ltr">
            <svg
              className="stats__chart"
              viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
              role="img"
              aria-label={t('stats.chartLabel', { count: summary.count })}
            >
              {chart.bars.map((bar, i) => {
                const height = Math.max(3, bar.height * BAR_AREA)
                const x = i * slot + 5
                const width = slot - 10
                return (
                  <g key={bar.value}>
                    <rect
                      x={x}
                      y={BASELINE - height}
                      width={width}
                      height={height}
                      rx={3}
                      className={cx('stats__bar', bar.isMode && 'is-mode')}
                    />
                    <text x={x + width / 2} y={BASELINE - height - 5} textAnchor="middle" className="stats__bar-count">
                      {bar.count}
                    </text>
                    <text x={x + width / 2} y={BASELINE + 16} textAnchor="middle" className="stats__bar-label">
                      {formatNumber(bar.value)}
                    </text>
                  </g>
                )
              })}
              <line x1={0} x2={chartWidth} y1={BASELINE} y2={BASELINE} className="stats__axis" />
              {chart.medianX !== null && (
                <line
                  x1={chart.medianX * chartWidth}
                  x2={chart.medianX * chartWidth}
                  y1={BASELINE - BAR_AREA - 8}
                  y2={BASELINE}
                  className="stats__median-line"
                />
              )}
              {chart.meanX !== null && (
                <line
                  x1={chart.meanX * chartWidth}
                  x2={chart.meanX * chartWidth}
                  y1={BASELINE - BAR_AREA - 8}
                  y2={BASELINE}
                  className="stats__mean-line"
                />
              )}
            </svg>
          </div>
          <div className="stats__legend">
            <span>
              <span className="stats__legend-mean" aria-hidden="true" /> {t('stats.mean')}{' '}
              <span dir="ltr">{formatNumber(summary.mean)}</span>
            </span>
            <span>
              <span className="stats__legend-median" aria-hidden="true" /> {t('stats.median')}{' '}
              <span dir="ltr">{formatNumber(summary.median)}</span>
            </span>
            <span>
              <span className="stats__legend-mode" aria-hidden="true" /> {t('stats.mode')}
            </span>
          </div>

          <Button
            small
            onClick={() => {
              placeLiveResult('statistics', `${t('teach.statistics')}: ${resultSummary(values, labels)}`, { values })
            }}
          >
            {t(updating ? 'live.updateOnPage' : 'stats.placeOnPage')}
          </Button>
        </>
      ) : (
        <p className="stats__empty">{t('stats.empty')}</p>
      )}
      <p className="stats__hint">{t('stats.hint')}</p>
    </div>
  )
}
