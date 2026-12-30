import type { Asset, ExportRecord, Product } from './types.ts'
import { normalizeAssetFields, normalizeProjectFields } from './fields.ts'
import { normalizeTemplate } from './template.ts'

// 统一出口：任何来源返回的记录，进入界面前都经过同一规范化。
export function normalizeAssetRecord(asset: Asset): Asset {
  return { ...asset, ...normalizeAssetFields(asset) }
}

export function normalizeProjectRecord(product: Product): Product {
  const normalized: Product = { ...product, ...normalizeProjectFields(product) }
  if (product.template) normalized.template = normalizeTemplate(product.template)
  return normalized
}

export function normalizeExportRecord(record: ExportRecord): ExportRecord {
  return { ...record, ...normalizeProjectFields(record), format: record.format === 'png' ? 'png' : 'jpg' }
}