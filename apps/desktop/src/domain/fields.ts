import type { Asset, AssetFields, FieldIssue, ProjectFields } from './types.ts'
import { ASSET_FIELDS, ASSET_FILENAME_MAX_BYTES, PROJECT_FIELDS } from './specs.ts'
import { byteLength, cleanText } from './shared.ts'

const INVALID_NAME_CHARS = /[/\\:*?"<>|]/
const CONTROL_CHARS = /\p{Cc}/u
const RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
])

export function normalizeAssetFields(input: Partial<AssetFields>): AssetFields {
  return {
    library: cleanText(input.library),
    barcode: cleanText(input.barcode),
    name: cleanText(input.name),
  }
}

export function normalizeProjectFields(input: Partial<ProjectFields>): ProjectFields {
  return {
    code: cleanText(input.code),
    barcode: cleanText(input.barcode),
    details: cleanText(input.details),
  }
}

export function validFilePart(value: string): boolean {
  if (!value || byteLength(value) > ASSET_FIELDS.library.maxBytes || value === '.' || value === '..') return false
  if (/[ .]$/.test(value) || CONTROL_CHARS.test(value) || INVALID_NAME_CHARS.test(value)) return false
  return !RESERVED_NAMES.has((value.split('.')[0] || '').toUpperCase())
}

export function validateAssetFields(fields: AssetFields): FieldIssue[] {
  const issues: FieldIssue[] = []
  const invalid = (key: keyof typeof ASSET_FIELDS, label: string, extra = '') =>
    issues.push({ field: key, message: `${label}无效${extra}：不能包含 / \\ : * ? " < > | 等字符，不能以空格或点结尾，且不超过 ${ASSET_FIELDS[key].maxBytes} 字节` })
  if (!fields.library) issues.push({ field: 'library', message: '请填写品牌素材库' })
  else if (!validFilePart(fields.library)) invalid('library', '品牌素材库')
  if (!fields.barcode) issues.push({ field: 'barcode', message: '请填写条码' })
  else if (fields.barcode.includes('_')) issues.push({ field: 'barcode', message: '条码不能包含下划线' })
  else if (!validFilePart(fields.barcode)) invalid('barcode', '条码')
  if (!fields.name) issues.push({ field: 'name', message: '请填写素材名称' })
  else if (!validFilePart(fields.name)) invalid('name', '名称')
  if (!issues.length && byteLength(`${fields.barcode}_${fields.name}`) > ASSET_FILENAME_MAX_BYTES) {
    issues.push({ field: 'name', message: `条码和名称合计不能超过 ${ASSET_FILENAME_MAX_BYTES} 字节` })
  }
  return issues
}

export function validateProjectFields(fields: ProjectFields, options: { requireCode?: boolean; emptyCodeMessage?: string } = {}): FieldIssue[] {
  const { requireCode = true, emptyCodeMessage = '请填写商品编码' } = options
  const issues: FieldIssue[] = []
  if (!fields.code && requireCode) issues.push({ field: 'code', message: emptyCodeMessage })
  else if (byteLength(fields.code) > PROJECT_FIELDS.code.maxBytes) issues.push({ field: 'code', message: `商品编码过长（最多 ${PROJECT_FIELDS.code.maxBytes} 字节）` })
  if (byteLength(fields.barcode) > PROJECT_FIELDS.barcode.maxBytes) issues.push({ field: 'barcode', message: `条码过长（最多 ${PROJECT_FIELDS.barcode.maxBytes} 字节）` })
  if (byteLength(fields.details) > PROJECT_FIELDS.details.maxBytes) issues.push({ field: 'details', message: `产品明细过长（最多 ${PROJECT_FIELDS.details.maxBytes} 字节）` })
  return issues
}

export function assetToFields(asset: Pick<Asset, 'library' | 'barcode' | 'name'>): AssetFields {
  return normalizeAssetFields(asset)
}