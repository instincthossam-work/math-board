export type Mode = 'comp'|'cmplx'|'stat'|'eqn'|'matrix'|'vector'|'table'|'base'|'ineq'|'ratio'|'dist'|'exact'
export type Angle = 'deg'|'rad'|'grad'
export type Choice = {value:string;en:string;ar:string}
export type Field = {id:string;en:string;ar:string;initial:string;options?:Choice[];rows?:number}
export type Action = {id:string;en:string;ar:string}
export type Answer = {expression:string;result:string;numeric:number|null}
export type Environment = {angleMode:Angle;complex:boolean;ans:number;vars:Record<string,number>}
export const modes: [Mode,string,string][]
export function config(mode:Mode,values?:Record<string,string>):{fields:Field[];actions:Action[]}
export function defaults(mode:Mode):Record<string,string>
export function changeField(mode:Mode,values:Record<string,string>,id:string,value:string):Record<string,string>
export function evaluateExpression(expr:string,env:Environment):Answer
export function calculateMode(mode:Mode,values:Record<string,string>,id:string,env:Environment):Answer
export function calculus(expr:string,op:string,x:string,y:string,env:Environment):Answer
export function fraction(n:number):string
export const constants:[string,string,number][]
export const conversions:[string,number][]
export function naturalHtml(expr:string):string
