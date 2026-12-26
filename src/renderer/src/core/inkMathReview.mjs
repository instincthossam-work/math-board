import { recognizeMathExpression } from './inkMathRecognizer.mjs'

const MAX_STROKES = 80, MAX_POINTS_PER_STROKE = 512
const digits = '٠١٢٣٤٥٦٧٨٩'
const sup = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** Adapt selected editable vector pen strokes, using their unmodified samples. */
export function recognizeSelectedMath(objects) {
  const strokes = objects.filter(o => o.type === 'stroke' && o.tool === 'pen')
  if (!strokes.length || strokes.length > MAX_STROKES) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const input = []
  let totalPoints = 0
  for (const s of strokes) {
    const pts = s.rawPoints ?? s.points
    if (pts.length < 3 || pts.length % 3 || pts.length > 150000 ||
        !pts.every(Number.isFinite)) return null
    const n = pts.length / 3
    if ((totalPoints += n) > 120000) return null
    const count = Math.min(n, MAX_POINTS_PER_STROKE)
    const samples = []
    for (let i = 0; i < count; i++) {
      const j = (count === 1 ? 0 : Math.round(i * (n - 1) / (count - 1))) * 3
      const x = pts[j], y = pts[j + 1]
      minX = Math.min(minX, x); minY = Math.min(minY, y)
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
      samples.push({ x, y, pressure: pts[j + 2], t: i })
    }
    input.push({ points: samples })
  }
  const extent = Math.max(maxX - minX, maxY - minY)
  if (!Number.isFinite(extent) || extent < 4) return null
  const scale = Math.min(8, Math.max(0.1, 700 / extent))
  const normalized = input.map(s => ({ points: s.points.map(p => ({
    ...p, x: (p.x - minX) * scale, y: (p.y - minY) * scale
  })) }))
  const r = recognizeMathExpression(normalized)
  if (!r.text || r.text.includes('؟') || r.confidence < 0.22) return null
  return { text: r.text, latex: recognitionToLatex(r.text), heuristicScore: r.confidence }
}

/** Translate the bounded template recognizer notation into an editable TeX
 * suggestion. Preserve grouping; no evaluation, no automatic replacement. */
export function recognitionToLatex(source) {
  const s = String(source).replace(/[٠-٩]/g, d => String(digits.indexOf(d)))
  const symbols = { '×': '\\times ', '÷': '\\div ', 'π': '\\pi ', 'θ': '\\theta ',
    '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '±': '\\pm ', '∞': '\\infty ', '%': '\\%' }
  const closeParen = (start, end) => {
    let depth = 0
    for (let j = start; j < end; j++) {
      if (s[j] === '(') depth++
      if (s[j] === ')' && --depth === 0) return j
    }
    return -1
  }
  // closeParen only decrements when encountering a closing paren.
  const parse = (from, end, depth = 0) => {
    if (depth > 50) return s.slice(from, end).replace(/[\\{}]/g, '')
    let out = '', i = from
    while (i < end) {
      let ch = s[i]
      if (ch === '(') {
        const j = closeParen(i, end)
        if (j >= 0) {
          const a = parse(i + 1, j, depth + 1)
          if (s[j + 1] === '/' && s[j + 2] === '(') {
            const k = closeParen(j + 2, end)
            if (k >= 0) {
              out += '\\frac{' + a + '}{' + parse(j + 3, k, depth + 1) + '}'
              i = k + 1; continue
            }
          }
          out += '(' + a + ')'; i = j + 1; continue
        }
      }
      if (ch === '√' || sup.includes(ch)) {
        let k = i, index = ''
        while (k < end && sup.includes(s[k])) index += String(sup.indexOf(s[k++]))
        if (s[k] === '√' && s[k + 1] === '(') {
          const j = closeParen(k + 1, end)
          if (j >= 0) {
            out += '\\sqrt' + (index ? '[' + index + ']' : '') + '{' + parse(k + 2, j, depth + 1) + '}'
            i = j + 1; continue
          }
        }
      }
      if (ch === '^' || ch === '_') {
        let k = i + 1, value = ''
        if (s[k] === '(') {
          const j = closeParen(k, end)
          if (j >= 0) { value = parse(k + 1, j, depth + 1); k = j + 1 }
        } else {
          const m = /^[+-]?\d+|^[A-Za-zسصعπθ]/.exec(s.slice(k, end))
          if (m) { value = symbols[m[0]] || m[0]; k += m[0].length }
        }
        if (value) { out += ch + '{' + value + '}'; i = k; continue }
      }
      const fn = /^(asin|acos|atan|sin|cos|tan|cot|sec|csc|log|ln|lim|exp|sinh|cosh|tanh)(?=\(|_)/.exec(s.slice(i, end))
      if (fn) {
        out += '\\operatorname{' + fn[0] + '}'
        i += fn[0].length; continue
      }
      if (!'\\{}'.includes(ch)) out += symbols[ch] || ch
      i++
    }
    return out
  }
  return parse(0, s.length)
}
