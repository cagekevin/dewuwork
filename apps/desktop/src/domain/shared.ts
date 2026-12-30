const encoder = new TextEncoder()

export const byteLength = (value: string) => encoder.encode(value).length
export const cleanText = (value: unknown) => typeof value === 'string' ? value.trim() : ''
export const finiteOr = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}