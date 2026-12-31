// 领域原语的类型定义。
export type Asset = { id: string; library: string; barcode: string; name: string; url: string; archived: boolean }
export type Layer = { id: string; assetId?: string; role: 'main'|'gift'|'text'; x: number; y: number; width: number; height: number; rotation: number; text?: string; fontSize?: number; color?: string }
export type Template = { layers: Layer[]; mode: 'main'|'gift'|'text'; format: 'jpg'|'png'; size: number; jpgSize?: number }
export type Product = { code: string; barcode: string; details: string; version: number; template?: Template }
export type ExportRecord = { id: string; code: string; barcode: string; details: string; version: number; format: 'jpg'|'png'; size: number; url: string }
export type VersionSnapshot = { code: string; version: number; template: Template }
export type ExportRequest = { code: string; version: number; requestId: string; format: 'jpg'|'png'; size: number }
export type HostConfig = { url: string; credential: string }
export type HostStatus = {
  supported: boolean
  enabled: boolean
  running: boolean
  port: number
  token: string
  localUrl: string
  lanUrls: string[]
  logPath: string
  error: string | null
}

export type AssetFields = { library: string; barcode: string; name: string }
export type ProjectFields = { code: string; barcode: string; details: string }
export type Draft = ProjectFields & { version: number; template: Template }
export type FieldIssue = { field: string; message: string }

export type FieldKey = 'productCode' | 'mainProduct'
export type FieldGuide = {
  domId: string
  panel: 'right-info' | 'left-assets'
  label: string
  location: string
  message: string
  placeholder?: string
  required?: boolean
}