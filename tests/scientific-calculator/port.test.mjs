import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {defaults, calculateMode, evaluateExpression, calculus, changeField, modes, fraction} from '../../src/renderer/src/core/scientific-calculator/modes.mjs';
const require=createRequire(import.meta.url);
const {exactCompute}=require('../../src/renderer/public/scientific-calculator/exact-worker.js');
const nerdamer=require('../../src/renderer/public/scientific-calculator/vendor/nerdamer/nerdamer-2.1.0.js');
const env={angleMode:'deg',complex:false,ans:0,vars:{}};
const ev=(x,e=env)=>evaluateExpression(x,e);
const calc=(m,a,v=defaults(m))=>calculateMode(m,v,a,env);
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,String(a));
test('preserve rich numeric syntax, scientific notation, root(value,index), trig boundaries and arithmetic',()=>{
 for(const [e,r] of [['2+3*4',14],['(2+3)*4',20],['2^3^2',512],['-2^2',-4],['2π',2*Math.PI],['3(4)',12],['5!',120],['6 ÷ 3 × 2 − 1',3],['sin(30)',.5],['cos(90)',0],['sqrt(16)+log(1000)+ln(e)',8],['root(27,3)',3],['1e-3+2E3',2000.001],['cot(45)',1],['sec(60)',2],['csc(30)',2]]) near(ev(e).numeric,r);
 for(const e of ['1/0','sqrt(-1)','2+','alert(1)','tan(90)','cot(0)','sec(90)','csc(0)'])assert.throws(()=>ev(e));
 assert.equal(ev('5!!').numeric,15);assert.equal(ev('(-1)!!').numeric,1);assert.equal(ev('0!!').numeric,1);assert.throws(()=>ev('5!!!'));assert.throws(()=>ev('1000!!'));assert.ok(ev('(5!)!').numeric>1e190);
 assert.throws(()=>ev('ncr(1000000000,500000000)'));assert.throws(()=>ev('npr(1000000000,500000000)'));
 assert.equal(ev('ans+A',{...env,ans:8,vars:{a:5}}).numeric,13);
 assert.equal(fraction(.5),'1/2');
});
test('complex formatting preserves actual angle mode',()=>{
 const z=ev('(1+2i)*(3-4i)',{...env,complex:true});assert.match(z.result,/11.*2i/);
 assert.match(ev('i',{...env,complex:true,angleMode:'rad'}).result,/rad/);
 assert.match(ev('i',{...env,complex:true,angleMode:'grad'}).result,/gon/);
});
test('matrix, vector, equation, statistics, table, bases',()=>{
 assert.match(calc('matrix','A×B').result,/19.*22/);
 assert.equal(calc('matrix','rank A').numeric,2);
 assert.match(calc('vector','vectors').result,/A·B = 32/);
 assert.match(calc('eqn','solve').result,/x1 = 3/);
 const c=changeField('eqn',defaults('eqn'),'kind','cubic');
 assert.match(calc('eqn','solve',c).result,/3/);
 assert.equal(calc('stat','stats').numeric,5);
 assert.match(calc('table','table').result,/x=3  f=3/);
 assert.equal(calc('base','convert').numeric,255);
});
test('inequality, ratio, all three distributions',()=>{
 assert.match(calc('ineq','solve').result,/\(2, 3\)/);
 assert.equal(calc('ratio','solve').result,'d = 9');
 near(calc('dist','prob').numeric,.975002,1e-6);
 const b=changeField('dist',defaults('dist'),'kind','binomial');b.op='pmf';near(calc('dist','prob',b).numeric,.24609375);
 const p=changeField('dist',defaults('dist'),'kind','poisson');p.op='pmf';near(calc('dist','prob',p).numeric,.22404180765538775);
});
test('numeric calculus, safe finite results',()=>{
 near(calculus('x^2-4','solve','1','0',env).numeric,2);
 near(calculus('x^2','derivative','2','0',env).numeric,4,1e-7);
 near(calculus('x^2','integral','0','3',env).numeric,9,1e-7);
 assert.equal(calculus('x','sum','1','3',env).numeric,6);
 assert.throws(()=>calculus('x','sum','1.5','3',env));
});
test('pinned exact worker: correct logarithm base, RAD trig, derivative roundtrip, no scripting',()=>{
 for(const [e,r] of [['log(1000)','3'],['ln(e)','1'],['log(1+99)','2'],['sin(pi/6)','1/2'],['sqrt(18)+sqrt(8)','5*2^(1/2)']]) assert.equal(exactCompute(nerdamer,e).text,r);
 const d=exactCompute(nerdamer,'log(x)','derivative');
 assert.match(d.display,/ln\(10\)/);near(ev(exactCompute(nerdamer,d.display).text,{...env,vars:{x:10}}).numeric,1/(10*Math.log(10)));
 assert.throws(()=>exactCompute(nerdamer,'5!!'));assert.throws(()=>exactCompute(nerdamer,'log(100,2)'));assert.throws(()=>exactCompute(nerdamer,'import(x)'));
 assert.equal(modes.length,12);
});
