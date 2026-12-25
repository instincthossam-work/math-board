import { useState } from 'react'
import { evaluate, formatResult, type AngleMode } from '../../core/calculator'
import { makeCalcState } from '../../core/calcOverlay'
import { publishCalc } from '../canvas/bus'
import { useT } from '../../i18n'
import { insertTextAt } from '../../state/ops'
import { useUi } from '../../state/ui'
import { Button, cx, Segmented } from '../primitives'

const KEYS: (string | [string, string])[] = [
  ['sin', 'sin('],
  ['cos', 'cos('],
  ['tan', 'tan('],
  ['π', 'π'],
  ['√', '√('],
  ['x²', '^2'],
  ['xʸ', '^'],
  ['(', '('],
  [')', ')'],
  ['n!', '!'],
  '7',
  '8',
  '9',
  ['÷', '÷'],
  ['log', 'log('],
  '4',
  '5',
  '6',
  ['×', '×'],
  ['ln', 'ln('],
  '1',
  '2',
  '3',
  ['−', '−'],
  ['%', '%'],
  '0',
  '.',
  ['ans', 'ans'],
  ['+', '+'],
  ['=', '=']
]

export function CalculatorWidget() {
  const t = useT()
  const [expr, setExpr] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<AngleMode>('deg')
  const [ans, setAns] = useState('0')
  const [history, setHistory] = useState<{ expr: string; result: string }[]>([])

  const compute = () => {
    if (!expr.trim()) return
    try {
      const v = evaluate(expr.replace(/ans/g, `(${ans})`), mode)
      const r = formatResult(v)
      setResult(r)
      setError(null)
      setAns(r)
      setHistory((h) => [{ expr, result: r }, ...h].slice(0, 6))
      // Publish the finished equation for the lesson-recording badge;
      // only a landed "=" is ever published, never typing or errors.
      publishCalc(makeCalcState(expr, r, performance.now()))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('widget.error'))
      setResult(null)
      publishCalc(null)
    }
  }

  const press = (k: string) => {
    if (k === '=') return compute()
    publishCalc(null)
    setExpr((e) => e + k)
    setError(null)
  }

  return (
    <div className="calc">
      <div className="calc__screen">
        <input
          className="calc__expr"
          value={expr}
          aria-label={t('widget.expression')}
          placeholder="0"
          onChange={(e) => {
            publishCalc(null)
            setExpr(e.target.value)
            setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') compute()
            if (e.key === 'Escape') {
              publishCalc(null)
              setExpr('')
              setResult(null)
            }
          }}
        />
        <div className={cx('calc__result', error && 'is-error')} aria-live="polite">
          {error ?? (result !== null ? `= ${result}` : ' ')}
        </div>
      </div>
      <div className="row">
        <Segmented
          label={t('widget.angleUnit')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'deg', label: t('widget.deg') },
            { value: 'rad', label: t('widget.rad') }
          ]}
        />
        <span className="spacer" />
        <Button small variant="ghost" onClick={() => { publishCalc(null); setExpr((e) => e.slice(0, -1)) }}>
          ⌫
        </Button>
        <Button
          small
          variant="ghost"
          onClick={() => {
            publishCalc(null)
            setExpr('')
            setResult(null)
            setError(null)
          }}
        >
          C
        </Button>
      </div>
      <div className="calc__keys">
        {KEYS.map((k) => {
          const [label, ins] = typeof k === 'string' ? [k, k] : k
          return (
            <button key={label} type="button" className={cx('calc__key', /^[0-9.]$/.test(label) && 'is-digit', label === '=' && 'is-equals')} onClick={() => press(ins)}>
              {label}
            </button>
          )
        })}
      </div>
      <Button
        small
        disabled={result === null}
        onClick={() => {
          if (result === null) return
          insertTextAt(`${expr} = ${result}`)
          useUi.getState().setTool('select')
        }}
      >
        {t('widget.placeResult')}
      </Button>
      {history.length > 0 && (
        <ul className="calc__history">
          {history.map((h, i) => (
            <li key={i}>
              <button type="button" onClick={() => { publishCalc(null); setExpr(h.expr) }}>
                {h.expr} = <strong>{h.result}</strong>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
