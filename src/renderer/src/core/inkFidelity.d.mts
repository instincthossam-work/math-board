import type { BoardObject } from './model'
export function smoothInkPoints(points: number[], strength?: number, width?: number): number[]
export function refineInk<T extends BoardObject>(stroke: T, strength?: number): T
export function restoreInk<T extends BoardObject>(stroke: T): T
