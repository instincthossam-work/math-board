import { useEffect, useRef, useState } from 'react'
import { makeCalcState } from '../../core/calcOverlay'
import { publishCalc } from '../canvas/bus'
import { useLocale, useT } from '../../i18n'
import { placeLiveResult, useLiveSeed } from '../../state/liveEdit'
import { modes, defaults, config, changeField, evaluateExpression, calculateMode, calculus, fraction, constants, conversions, naturalHtml,
  type Mode, type Angle, type Answer, type Environment } from '../../core/scientific-calculator/modes.mjs'
import './scientific-calculator.css'

const KEY_ROWS: [string,string,string][] = [
  ['sin','sin(','asin('],['cos','cos(','acos('],['tan','tan(','atan('],['π','π','e'],['√','sqrt(','cbrt('],
  ['x²','^2','^(-1)'],['xʸ','^','root('],['(','(','abs('],[')',')',','],['n!','!','!!'],
  ['7','7','sinh('],['8','8','cosh('],['9','9','tanh('],['÷','÷','ncr('],['log','log(','log2('],
  ['4','4','sec('],['5','5','csc('],['6','6','cot('],['×','×','npr('],['ln','ln(','exp('],
  ['1','1','A'],['2','2','B'],['3','3','C'],['−','−','gcd('],['%','%','lcm('],
  ['0','0','D'],['.','.','E'],['ans','ans','F'],['+','+','i'],['=','=','=' ]
]
const VARS=['A','B','C','D','E','F','X','Y','M']
const memoryKey='teachboard.scientificCalculator.memory.v1'
function readMemory():Record<string,number>{
  try {
    const raw=JSON.parse(localStorage.getItem(memoryKey)||'{}')
    return Object.fromEntries(VARS.flatMap(v=>typeof raw?.[v.toLowerCase()]==='number'&&Number.isFinite(raw[v.toLowerCase()])?[[v.toLowerCase(),raw[v.toLowerCase()]]]:[]))
  } catch { return {} }
}
type HistoryItem = Answer & {mode:Mode;fields:Record<string,string>;input:string}
interface ExactMessage {id:number;result?:{text:string;display:string;latex:string};error?:string}
export function CalculatorWidget() {
  const t=useT(), ar=useLocale()==='ar'
  const L=(en:string,arabic:string)=>ar?arabic:en
  const [mode,setMode]=useState<Mode>('comp'), [angle,setAngle]=useState<Angle>('deg')
  const [expr,setExpr]=useState(''), [answer,setAnswer]=useState<Answer|null>(null), [error,setError]=useState('')
  const [ans,setAns]=useState(0), [memory,setMemory]=useState(readMemory), [variable,setVariable]=useState('A')
  const [history,setHistory]=useState<HistoryItem[]>([]), [shift,setShift]=useState(false), [alpha,setAlpha]=useState(false)
  const [fields,setFields]=useState<Record<string,string>>({}), [busy,setBusy]=useState(false)
  const [calcOp,setCalcOp]=useState('solve'), [boundA,setBoundA]=useState('1'), [boundB,setBoundB]=useState('2')
  const input=useRef<HTMLInputElement>(null), worker=useRef<Worker|null>(null), timeout=useRef<ReturnType<typeof setTimeout>|null>(null)
  const revision=useRef(0), nextId=useRef(0), alive=useRef(true)
  const activeAngle=mode==='exact'?'rad':angle
  const env:Environment={angleMode:activeAngle,complex:mode==='cmplx',ans,vars:memory}
  const keypadMode=mode==='comp'||mode==='cmplx'
  const d=config(mode,fields)
  function stopWorker(){
    if(timeout.current!==null)clearTimeout(timeout.current)
    timeout.current=null
    worker.current?.terminate();worker.current=null
  }
  useEffect(()=>{
    alive.current=true
    return ()=>{alive.current=false;revision.current++;stopWorker()}
  },[])
  function invalidate(){
    revision.current++;stopWorker();setBusy(false);setAnswer(null);setError('');publishCalc(null)
  }
  function store(a:Answer){
    setAnswer(a);setError('')
    if(a.numeric!==null)setAns(a.numeric)
    setHistory(h=>[{...a,mode,fields:{...fields},input:expr},...h].slice(0,20))
    // The rich recorder owns badge visibility, expiry, and placement.
    publishCalc(makeCalcState(a.expression,a.result,performance.now()))
  }
  function failure(e:unknown){
    setAnswer(null);setError(e instanceof Error?e.message:String(e));publishCalc(null)
  }
  function run(fn:()=>Answer){
    invalidate()
    try{store(fn())}catch(e){failure(e)}
  }
  function compute(){if(expr.trim())run(()=>evaluateExpression(expr,env))}
  function changeMode(value:Mode){
    invalidate();setMode(value);setFields(defaults(value));setShift(false);setAlpha(false)
  }
  function updateExpr(v:string){invalidate();setExpr(v.slice(0,500))}
  function keypad(k:string){
    const el=input.current
    if(k==='='){compute();return}
    const oldStart=el?.selectionStart??expr.length, end=el?.selectionEnd??oldStart
    const start=k==='⌫'&&oldStart===end?Math.max(0,oldStart-1):oldStart
    const insert=k==='⌫'?'':k
    updateExpr(expr.slice(0,start)+insert+expr.slice(end))
    requestAnimationFrame(()=>{el?.focus({preventScroll:true});el?.setSelectionRange(start+insert.length,start+insert.length)})
    setShift(false);setAlpha(false)
  }
  function setMem(op:string){
    const name=op==='M+'||op==='M−'?'m':variable.toLowerCase()
    if(op==='RCL'){if(memory[name]===undefined){setError(L('Memory variable is empty','متغير الذاكرة فارغ'));return}keypad(variable);return}
    if(answer?.numeric==null){setError(L('Calculate a numeric value first','احسب قيمة رقمية أولًا'));return}
    const value=op==='STO'?answer.numeric:(memory[name]??0)+(op==='M+'?answer.numeric:-answer.numeric)
    if(!Number.isFinite(value)){setError(L('Memory value out of range','القيمة خارج نطاق الذاكرة'));return}
    const next={...memory,[name]:value};setMemory(next)
    try{localStorage.setItem(memoryKey,JSON.stringify(next))}catch{}
  }
  function runExact(){
    invalidate()
    const version=revision.current, id=++nextId.current, expression=fields.expr||'', op=fields.op||'simplify'
    setBusy(true)
    try {
      if(typeof Worker==='undefined')throw Error(L('Exact worker unavailable','المحرك الرمزي غير متاح'))
      const w=new Worker(new URL('./scientific-calculator/exact-worker.js',document.baseURI))
      worker.current=w
      const current=()=>alive.current&&revision.current===version&&worker.current===w
      const fail=(message:string)=>{if(!current())return;stopWorker();setBusy(false);failure(new Error(message))}
      w.onmessage=({data}:MessageEvent<ExactMessage>)=>{
        if(!current()||data.id!==id)return
        if(data.error){fail(data.error);return}
        const r=data.result
        if(!r||typeof r.display!=='string'){fail(L('Invalid exact result','نتيجة رمزية غير صالحة'));return}
        stopWorker();setBusy(false)
        store({expression,result:r.display,numeric:null})
      }
      w.onerror=()=>fail(L('Could not load the local exact engine','تعذر تحميل المحرك الرمزي المحلي'))
      timeout.current=setTimeout(()=>fail(L('Exact calculation timed out','انتهت مهلة التبسيط الدقيق')),3000)
      w.postMessage({id,expression,operation:op})
    } catch(e){stopWorker();setBusy(false);failure(e)}
  }
  const resultOutput=<output aria-live="polite" className="rich-scicalc__result" data-error={!!error} dir="ltr">{error|| (busy?L('Calculating…','جارٍ الحساب…'):answer?.result||' ')}</output>
  const insert=()=>{
    if(!answer)return
    placeLiveResult('calculator',answer.expression+' = '+answer.result,{mode,angle,expr,fields})
  }
  const updating=useLiveSeed('calculator',s=>{
    if(!modes.some(m=>m[0]===s.mode))return
    changeMode(s.mode as Mode)
    if(s.angle==='deg'||s.angle==='rad'||s.angle==='grad')setAngle(s.angle)
    setExpr(s.expr);setFields(s.fields)
  })
  return <div className="rich-scicalc" dir={ar?'rtl':'ltr'} data-mode={mode} onWheel={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <div className="rich-scicalc__heading">
      <label>{L('Mode','الوضع')}<select aria-label={L('Calculator mode','وضع الآلة')} value={mode} onChange={e=>changeMode(e.target.value as Mode)}>{modes.map(([id,en,arabic])=><option key={id} value={id}>{L(en,arabic)}</option>)}</select></label>
      <label>{L('Angle','الزاوية')}<select aria-label={L('Angle mode','وضع الزاوية')} disabled={mode==='exact'} value={activeAngle} onChange={e=>{invalidate();setAngle(e.target.value as Angle)}}><option value="deg">DEG</option><option value="rad">RAD</option><option value="grad">GRAD</option></select></label>
    </div>
    {keypadMode&&<>
      <div className="rich-scicalc__screen" dir="ltr">
        <div className="rich-scicalc__natural" aria-hidden="true" dangerouslySetInnerHTML={{__html:naturalHtml(expr)}}/>
        <input ref={input} value={expr} dir="ltr" aria-label={t('widget.expression')} placeholder="0" autoComplete="off" spellCheck={false} maxLength={500}
          onChange={e=>updateExpr(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();compute()}if(e.key==='Escape'){e.preventDefault();updateExpr('')}}}/>
      </div>
      {resultOutput}
      <div className="rich-scicalc__controls">
        <button type="button" aria-pressed={shift} onClick={()=>{setShift(s=>!s);setAlpha(false)}}>SHIFT</button>
        <button type="button" aria-pressed={alpha} onClick={()=>{setAlpha(s=>!s);setShift(false)}}>ALPHA</button>
        <button type="button" aria-label={L('Backspace','حذف')} onMouseDown={e=>e.preventDefault()} onClick={()=>keypad('⌫')}>⌫</button>
        <button type="button" onClick={()=>updateExpr('')}>AC</button>
        <button type="button" disabled={answer?.numeric==null} onClick={()=>{if(answer?.numeric==null)return;const result=answer.result.includes('/')?String(answer.numeric):fraction(answer.numeric);const a={...answer,result};setAnswer(a);publishCalc(makeCalcState(a.expression,a.result,performance.now()))}}>S⇔D</button>
      </div>
      <div className="rich-scicalc__keys" dir="ltr">{KEY_ROWS.map(([label,k,s],i)=>{
        const value=alpha&&i<VARS.length?VARS[i]:shift?s:k
        return <button type="button" key={label} data-equals={k==='='} onMouseDown={e=>e.preventDefault()} onClick={()=>keypad(value)}>{alpha&&i<VARS.length?value:shift?s:label}</button>
      })}</div>
      {mode==='cmplx'&&<div className="rich-scicalc__controls">{['i','conj(','arg(','re(','im(','abs('].map(k=><button type="button" key={k} onClick={()=>keypad(k)}>{k}</button>)}</div>}
      <p className="rich-scicalc__hint">{L('root(value,index) • log base 10 • ln base e • n!! double factorial','root(القيمة،الرتبة) • log أساس 10 • ln طبيعي • n!! مضروب مزدوج')}</p>
      <div className="rich-scicalc__controls">
        <select aria-label={L('Memory variable','متغير الذاكرة')} value={variable} onChange={e=>setVariable(e.target.value)}>{VARS.map(v=><option key={v}>{v}</option>)}</select>
        {['STO','RCL','M+','M−'].map(k=><button type="button" key={k} onClick={()=>setMem(k)}>{k}</button>)}
      </div>
      <div className="rich-scicalc__controls">
        <select aria-label={L('Scientific constants','ثوابت علمية')} value="" onChange={e=>{if(e.target.value)keypad(e.target.value)}}><option value="">{L('Constants…','ثوابت…')}</option>{constants.map(([name,id])=><option key={id} value={id}>{ar?name:id}</option>)}</select>
        <select aria-label={L('Unit conversions','تحويل وحدات')} value="" onChange={e=>{if(e.target.value&&answer?.numeric!=null){const n=answer.numeric*conversions[Number(e.target.value)][1];run(()=>{if(!Number.isFinite(n))throw Error('Conversion outside numeric range');return {expression:answer.result+' × '+conversions[Number(e.target.value)][1],result:String(n),numeric:n}})}}}><option value="">{L('Conversions…','تحويلات…')}</option>{conversions.map(([name],i)=><option key={i} value={String(i)}>{name}</option>)}</select>
      </div>
      {mode==='comp'&&<details className="rich-scicalc__advanced"><summary>{L('Solve / calculus','حل / تفاضل وتكامل')}</summary>
        <div className="rich-scicalc__fields"><label>{L('Operation','العملية')}<select value={calcOp} onChange={e=>{invalidate();setCalcOp(e.target.value)}}><option value="solve">SOLVE</option><option value="derivative">d/dx</option><option value="integral">∫</option><option value="sum">Σ</option></select></label>
        <label>{L('x / lower bound','x / الحد الأدنى')}<input value={boundA} onChange={e=>{invalidate();setBoundA(e.target.value)}}/></label>
        {(calcOp==='integral'||calcOp==='sum')&&<label>{L('Upper bound','الحد الأعلى')}<input value={boundB} onChange={e=>{invalidate();setBoundB(e.target.value)}}/></label>}
        </div><button type="button" onClick={()=>run(()=>calculus(expr,calcOp,boundA,boundB,env))}>{L('Calculate','احسب')}</button>
      </details>}
    </>}
    {!keypadMode&&<>
      {mode==='exact'&&<p className="rich-scicalc__hint">{L('Exact algebra, RAD only. log is base 10; ln is natural. Check domains before applying a symbolic result.','حساب رمزي دقيق، RAD فقط. log أساس 10 وln طبيعي. راجع مجال التعريف.')}</p>}
      {mode==='ratio'&&<p className="rich-scicalc__hint">a : b = c : d</p>}
      <div className="rich-scicalc__fields">{d.fields.map(f=><label key={f.id} data-wide={!!f.rows||f.id==='expr'}>{L(f.en,f.ar)}
        {f.options?<select value={fields[f.id]??f.initial} onChange={e=>{invalidate();setFields(v=>changeField(mode,v,f.id,e.target.value))}}>{f.options.map(o=><option key={o.value} value={o.value}>{L(o.en,o.ar)}</option>)}</select>
        :f.rows?<textarea rows={f.rows} dir="ltr" value={fields[f.id]??f.initial} onChange={e=>{invalidate();setFields(v=>changeField(mode,v,f.id,e.target.value))}}/>
        :<input dir="ltr" value={fields[f.id]??f.initial} onChange={e=>{invalidate();setFields(v=>changeField(mode,v,f.id,e.target.value))}}
          onKeyDown={e=>{if(e.key==='Enter'&&d.actions.length===1){e.preventDefault();mode==='exact'?runExact():run(()=>calculateMode(mode,fields,d.actions[0].id,env))}}}/>}
      </label>)}</div>
      <div className="rich-scicalc__controls">{d.actions.map(a=><button key={a.id} type="button" disabled={busy} onClick={()=>mode==='exact'?runExact():run(()=>calculateMode(mode,fields,a.id,env))}>{L(a.en,a.ar)}</button>)}</div>
    </>}
    {!keypadMode&&resultOutput}
    <button className="rich-scicalc__insert" type="button" disabled={!answer||busy} onClick={insert}>{t(updating?'live.updateOnPage':'widget.placeResult')}</button>
    {history.length>0&&<details><summary>{L('History','السجل')} ({history.length})</summary><ul className="rich-scicalc__history">{history.map((h,i)=><li key={i}><button type="button" onClick={()=>{changeMode(h.mode);setExpr(h.input);setFields(h.fields)}}>{h.expression} = <strong>{h.result}</strong></button></li>)}</ul></details>}
  </div>
}
