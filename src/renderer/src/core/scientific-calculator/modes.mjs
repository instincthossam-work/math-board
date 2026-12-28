import S from './engine.mjs';
import E from './extended.mjs';

export const modes = [
 ['comp','Calculation','حساب'],['cmplx','Complex','أعداد مركبة'],['stat','Statistics','إحصاء'],
 ['eqn','Equations','معادلات'],['matrix','Matrices','مصفوفات'],['vector','Vectors','متجهات'],
 ['table','Function table','جدول دالة'],['base','Number bases','أنظمة عددية'],
 ['ineq','Inequalities','متباينات'],['ratio','Ratio','نسب وتناسب'],['dist','Distributions','توزيعات'],
 ['exact','Exact algebra','حساب رمزي دقيق']
];
const field=(id,en,ar,initial,options,rows)=>({id,en,ar,initial,options,rows});
const select=(id,en,ar,initial,options)=>field(id,en,ar,initial,options);
const fixed=(id,en,ar,initial,rows)=>field(id,en,ar,initial,undefined,rows);
const choice=(value,en,ar=en)=>({value,en,ar});
const action=(id,en,ar)=>({id,en,ar});
const defs = {
 stat:{fields:[fixed('data','Data: one value or x,y per line','بيانات: رقم أو زوج x,y في كل سطر','2\n4\n4\n4\n5\n5\n7\n9',4),fixed('z','Normal z','قيمة z','1.96')],actions:[action('stats','Statistics','إحصاء'),action('regression','Regression','انحدار'),action('normal','Normal CDF','احتمال طبيعي')]},
 eqn:{fields:[select('kind','Equation type','النوع','quad',[choice('quad','Quadratic','تربيعية'),choice('cubic','Cubic','تكعيبية'),choice('lin2','Two unknowns','مجهولان'),choice('lin3','Three unknowns','ثلاثة مجاهيل')]),fixed('coeff','Coefficients (rows, space separated)','المعاملات (صفوف وأرقام بمسافات)','1 -5 6',3)],actions:[action('solve','Solve','حل')]},
 matrix:{fields:[fixed('a','Matrix A (≤8×8)','المصفوفة A (حتى 8×8)','1 2\n3 4',3),fixed('b','Matrix B','المصفوفة B','5 6\n7 8',3)],actions:['A+B','A−B','A×B','det A','A⁻¹','Aᵀ','rank A'].map(x=>action(x,x,x))},
 vector:{fields:[fixed('a','Vector A','المتجه A','1,2,3'),fixed('b','Vector B','المتجه B','4,5,6')],actions:[action('vectors','Compute','احسب')]},
 table:{fields:[fixed('f','f(x)','f(x)','x^2-2x'),fixed('start','Start','من','-2'),fixed('end','End','إلى','3'),fixed('step','Step','خطوة','1')],actions:[action('table','Generate','ولّد الجدول')]},
 base:{fields:[fixed('value','Value','القيمة','FF'),select('from','From base','من أساس','16',['2','8','10','16'].map(x=>choice(x,x))),select('to','To base','إلى أساس','10',['2','8','10','16'].map(x=>choice(x,x)))],actions:[action('convert','Convert','حوّل'),...['and','or','xor','not'].map(x=>action(x,x.toUpperCase(),x.toUpperCase()))]},
 ineq:{fields:[fixed('a','a','a','1'),fixed('b','b','b','-5'),fixed('c','c','c','6'),select('rel','ax²+bx+c vs 0','مقارنة بالصفر','<',['<','<=','>','>='].map(x=>choice(x,x+' 0')))],actions:[action('solve','Solve','حل المتباينة')]},
 ratio:{fields:[fixed('a','a','a','2'),fixed('b','b','b','3'),fixed('c','c','c','6'),fixed('d','d (blank = unknown)','d (فارغة للمجهول)','')],actions:[action('solve','Solve/check','حل / تحقق'),action('reduce','Reduce a:b','بسّط a:b')]},
 dist:{fields:[select('kind','Distribution','التوزيع','normal',[choice('normal','Normal','طبيعي'),choice('binomial','Binomial','ثنائي الحدين'),choice('poisson','Poisson','بواسون')]),fixed('mean','μ Mean','μ المتوسط','0'),fixed('sd','σ Std dev','σ الانحراف','1'),fixed('n','n Trials','n عدد التجارب','10'),fixed('p','p Success','p احتمال النجاح','0.5'),fixed('lambda','λ Rate','λ المعدل','3'),select('op','Probability','الاحتمال','le',[choice('le','P(X ≤ x)'),choice('ge','P(X ≥ x)'),choice('range','P(x ≤ X ≤ b)'),choice('pdf','f(x) Density','f(x) الكثافة'),choice('pmf','P(X = x)')]),fixed('x','x','x','1.96'),fixed('end','b','b','2')],actions:[action('prob','Calculate','احسب')]},
 exact:{fields:[fixed('expr','Expression (RAD only)','التعبير (RAD فقط)','sqrt(18)+sqrt(8)'),select('op','Operation','العملية','simplify',[choice('simplify','Simplify','تبسيط'),choice('expand','Expand','توسيع'),choice('factor','Factor','تحليل'),choice('derivative','Derivative d/dx','مشتقة d/dx')])],actions:[action('exact','Calculate exactly','احسب بدقة')]},
};
export function config(mode,values={}){
 const d=defs[mode];if(!d)return {fields:[],actions:[]};
 if(mode!=='dist')return d;
 const kind=values.kind??'normal', hide=kind==='normal'?['n','p','lambda']:kind==='binomial'?['mean','sd','lambda']:['mean','sd','n','p'];
 return {...d,fields:d.fields.filter(f=>!hide.includes(f.id)&&(f.id!=='end'||values.op==='range')).map(f=>f.id==='op'?{...f,options:f.options.filter(o=>o.value!==(kind==='normal'?'pmf':'pdf'))}:f)};
}
export const defaults=mode=>Object.fromEntries((defs[mode]?.fields||[]).map(f=>[f.id,f.initial]));
export function changeField(mode,values,id,value){
 const next={...values,[id]:value};
 if(mode==='eqn'&&id==='kind')next.coeff={quad:'1 -5 6',cubic:'1 -6 11 -6',lin2:'2 1 5\n1 -1 1',lin3:'1 1 1 6\n2 -1 1 3\n1 2 -1 2'}[value];
 if(mode==='dist'&&id==='kind'){next.op='le';next.x=value==='normal'?'1.96':value==='binomial'?'5':'2';next.end=value==='normal'?'2':value==='binomial'?'6':'3';}
 return next;
}
const num=(s)=>{if(!String(s??'').trim()||!Number.isFinite(Number(s)))throw Error('Enter a finite number / أدخل رقمًا منتهيًا');return Number(s)};
const fmt=S.sciFormat;
const pair=(expression,result,numeric)=>({expression,result:String(result),numeric:Number.isFinite(numeric)?numeric:null});
const list=s=>{const a=String(s).trim().split(/[ ,]+/).filter(Boolean).map(num);if(a.length<1||a.length>3)throw Error('Vector length 1–3');return a;};
export function evaluateExpression(expr,env){
 const v=S.sciEvaluate(expr,env);
 if(typeof v==='number')return pair(expr,fmt(v),v);
 return pair(expr,S.sciFormatComplex(v)+'  ('+S.sciPolar(v,env.angleMode)+')',v.im===0?v.re:null);
}
export function calculateMode(mode,v,id,env){
 const label=(r,n)=>pair(modes.find(m=>m[0]===mode)?.[1]||mode,r,n);
 switch(mode){
 case 'stat':{
  if(id==='normal'){const x=num(v.z),r=S.normalCdf(x);return pair('P(Z≤'+x+')',fmt(r),r);}
  if(String(v.data).length>20000)throw Error('Too many data values');
  const data=S.parseDataList(v.data);
  if(id==='regression'){const r=S.regressionCalc(data.pairs);return label('y = '+fmt(r.a)+' + '+fmt(r.b)+'x; r='+fmt(r.r),r.b);}
  const r=S.statsCalc(data.values);return label('n='+r.n+'; Σx='+fmt(r.sum)+'; Σx²='+fmt(r.sumsq)+'\nmean='+fmt(r.mean)+'; median='+fmt(r.median)+'; mode='+r.mode.join(',')+'\nσ='+fmt(r.sdPop)+'; s='+fmt(r.sdSample)+'; min='+r.min+'; max='+r.max+'\nQ1='+fmt(r.q1)+'; Q3='+fmt(r.q3),r.mean);
 }
 case 'eqn':{
  const rows=String(v.coeff).trim().split(/\n/).map(r=>r.trim().split(/[ ,\t]+/).map(num));
  if(v.kind==='quad'||v.kind==='cubic'){const count=v.kind==='quad'?3:4;if(rows.length!==1||rows[0].length!==count)throw Error('Incorrect coefficients');const p=rows[0],r=v.kind==='quad'?S.solveQuadratic(...p):S.solveCubic(...p);return label(r.map((x,i)=>'x'+(i+1)+' = '+S.sciFormatComplex(x)).join('\n'));}
  const n=v.kind==='lin2'?2:3;if(rows.length!==n||rows.some(r=>r.length!==n+1))throw Error('Incorrect coefficients');const r=S.solveLinearSystem(rows.map(r=>r.slice(0,n)),rows.map(r=>r[n]));return label(r.map((x,i)=>'xyz'[i]+' = '+fmt(x)).join('\n'));
 }
 case 'matrix':{
  const A=S.parseMatrix(v.a);if(id==='det A'){const r=S.matDet(A);return pair(id,fmt(r),r);}if(id==='rank A'){const r=S.matRank(A);return pair(id,fmt(r),r);}
  const B=['A+B','A−B','A×B'].includes(id)?S.parseMatrix(v.b):null;
  return pair(id,S.formatMatrix(id==='A+B'?S.matAdd(A,B):id==='A−B'?S.matAdd(A,B,-1):id==='A×B'?S.matMul(A,B):id==='A⁻¹'?S.matInverse(A):S.matTranspose(A)));
 }
 case 'vector':{const r=S.vecOps(list(v.a),list(v.b));return label('A·B = '+fmt(r.dot)+'\nA×B = ('+r.cross.map(fmt).join(', ')+')\n|A| = '+fmt(r.normA)+'; |B| = '+fmt(r.normB)+'\nangle = '+fmt(r.angleDeg)+'°\nA+B = ('+r.add.map(fmt).join(', ')+')',r.dot);}
 case 'table':return pair('f(x)='+v.f,S.functionTable(v.f,num(v.start),num(v.end),num(v.step),env).map(r=>'x='+fmt(r.x)+'  f='+ (Number.isFinite(r.y)?fmt(r.y):'—')).join('\n'));
 case 'base':{const r=S.baseConvert(v.value,num(v.from),num(v.to));if(id==='convert')return pair(v.value+' (base '+v.from+')',r.text+' (base '+v.to+'); decimal '+r.value,r.value);const b=env.ans??0;if(!Number.isInteger(b)||Math.abs(b)>2147483647||Math.abs(r.value)>2147483647)throw Error('Bitwise operations require signed 32-bit integers');const x=S.bitwiseOp(r.value,b,id);return pair(id.toUpperCase(),x+' (binary '+x.toString(2)+')',x);}
 case 'ineq':{const r=E.solveInequality(v.a,v.b,v.c,v.rel);return pair(v.a+'x²+'+v.b+'x+'+v.c+' '+v.rel+' 0','x ∈ '+E.inequalityText(r));}
 case 'ratio':{const r=id==='reduce'?E.reduceRatio(v.a,v.b):E.solveRatio([v.a,v.b,v.c,v.d]);return label(r.text,r.approx);}
 case 'dist':{const args={x:v.x,end:v.end,operation:v.op};const r=v.kind==='normal'?E.normalProbability({...args,mean:v.mean,sd:v.sd}):v.kind==='binomial'?E.binomialProbability({...args,n:v.n,p:v.p}):E.poissonProbability({...args,lambda:v.lambda});const name={le:'P(X≤'+v.x+')',ge:'P(X≥'+v.x+')',range:'P('+v.x+'≤X≤'+v.end+')',pdf:'f('+v.x+')',pmf:'P(X='+v.x+')'}[v.op];return pair(name,fmt(r),r);}
 default:throw Error('Unsupported mode');
 }
}
export function calculus(expr,op,x,y,env){
 const a=num(x), b=op==='integral'||op==='sum'?num(y):0;
 if(op==='sum'&&(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||b<a))throw Error('Sum bounds must be ordered integers');
 const v=op==='solve'?S.solveNumeric(expr,a,env):op==='derivative'?S.numericDerivative(expr,a,env):op==='integral'?S.numericIntegral(expr,a,b,env):S.numericSum(expr,a,b,env);
 if(!Number.isFinite(v))throw Error('Undefined result');
 return pair(op+'('+expr+')',fmt(v),v);
}
export const fraction=n=>S.toFraction(n).text;
export const constants=S.SCI_CONSTANTS;
export const conversions=S.SCI_CONVERSIONS;
export const naturalHtml=S.naturalHtml;
