export type Asset = { id: string; library: string; barcode: string; name: string; url: string; archived: boolean }
export type Layer = { id: string; assetId?: string; role: 'main'|'gift'|'text'; x: number; y: number; width: number; height: number; rotation: number; text?: string; fontSize?: number; color?: string }
export type Template = { layers: Layer[]; mode: 'main'|'gift'|'text'; format: 'jpg'|'png'; size: number }
export type Product = { code: string; barcode: string; details: string; version: number; template?: Template }
export type ExportRecord = { id: string; code: string; barcode: string; details: string; version: number; format: string; size: number; url: string }
