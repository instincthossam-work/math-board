import type { BoardObject } from './model'
export interface InkMathSuggestion { text: string; latex: string; heuristicScore: number }
export function recognizeSelectedMath(objects: BoardObject[]): InkMathSuggestion | null
export function recognitionToLatex(source: string): string
