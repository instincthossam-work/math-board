export type InkPoint = { x: number; y: number; pressure?: number; t?: number }
export type RecognitionStroke = { points: InkPoint[] }
export type MathRecognition = { text: string; confidence: number; engine: string; isMock: boolean }
export function recognizeMathExpression(strokes: RecognitionStroke[], options?: { arabicIndic?: boolean; minSize?: number }): MathRecognition
export const GLYPH_TEMPLATES: [string, number[][][]][]
