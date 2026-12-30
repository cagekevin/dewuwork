// 领域原语的唯一规范：类型、字段、默认值、校验、规范化与界面定位都从这里读取。
export type Asset = { id: string; library: string; barcode: string; name: string; url: string; archived: boolean }
export type Layer = { id: string; assetId?: string; role: 'main'|'gift'|'text'; x: number; y: number; width: number; height: number; rotation: number; text?: string; fontSize?: number; color?: string }
export type Template = { layers: Layer[]; mode: 'main'|'gift'|'text'; format: 'jpg'|'png'; size: number; jpgSize?: number }
export type Product = { code: string; barcode: string; details: string; version: number; template?: Template }
export type ExportRecord = { id: string; code: string; barcode: string; details: string; version: number; format: 'jpg'|'png'; size: number; url: string }
export type VersionSnapshot = { code: string; version: number; template: Template }
export type ExportRequest = { code: string; version: number; requestId: string; format: 'jpg'|'png'; size: number }
export type HostConfig = { url: string; credential: string }
export const ASSET_FIELDS = {
  library: { key: 'library', label: '品牌素材库', placeholder: '输入品牌或素材库名称', required: true, maxBytes: 100 },
  barcode: { key: 'barcode', label: '条码', placeholder: '输入条码', required: true, maxBytes: 100 },
  name: { key: 'name', label: '名称', placeholder: '输入素材名称', required: true, maxBytes: 100 },
} as const

export const PROJECT_FIELDS = {
  code: { key: 'code', label: '商品编码', placeholder: '请输入商品编码（必填）', required: true, maxBytes: 100 },
  barcode: { key: 'barcode', label: '条码', placeholder: '输入条码', required: false, maxBytes: 100 },
  details: { key: 'details', label: '产品明细', placeholder: '名称、规格等', required: false, maxBytes: 500 },
} as const

export const ASSET_FILENAME_MAX_BYTES = 220
export const REQUIRED_BADGE = '必填'

export const TEMPLATE_SPEC = {
  maxLayers: 100,
  size: { min: 100, max: 600, default: 500 },
  jpgSize: { min: 100, max: 2000, default: 800 },
  maxCoordinate: 10000,
  textMaxChars: 300,
} as const

export const LAYER_FIELDS = {
  x: { key: 'x', label: 'X', aria: 'X', min: -TEMPLATE_SPEC.maxCoordinate, max: TEMPLATE_SPEC.maxCoordinate },
  y: { key: 'y', label: 'Y', aria: 'Y', min: -TEMPLATE_SPEC.maxCoordinate, max: TEMPLATE_SPEC.maxCoordinate },
  width: { key: 'width', label: 'W', aria: '宽度', min: 1, max: TEMPLATE_SPEC.maxCoordinate },
  height: { key: 'height', label: 'H', aria: '高度', min: 1, max: TEMPLATE_SPEC.maxCoordinate },
  rotation: { key: 'rotation', label: '°', aria: '旋转', min: -TEMPLATE_SPEC.maxCoordinate, max: TEMPLATE_SPEC.maxCoordinate },
  text: { key: 'text', label: '文字', placeholder: '输入文字', maxChars: TEMPLATE_SPEC.textMaxChars },
  fontSize: { key: 'fontSize', label: '字号', min: 8, max: 500, default: 42 },
  color: { key: 'color', label: '颜色', default: '#222222' },
} as const
export const LAYER_GEOMETRY_KEYS = ['x', 'y', 'width', 'height', 'rotation'] as const

export const EXPORT_SPEC = {
  jpg: { min: 100, max: 2000 },
  png: { min: 100, max: 600 },
} as const

export const HOST_SPEC = {
  defaultUrl: 'http://127.0.0.1:8787',
} as const

export const HOST_FIELDS = {
  url: { key: 'url', label: '主机地址', placeholder: 'http://192.168.1.10:8787' },
  credential: { key: 'credential', label: '访问凭据', placeholder: '请输入访问凭据' },
} as const

export const STORAGE_KEYS = {
  host: 'dewu.host',
  token: 'dewu.token',
  draft: 'dewu.draft',
} as const
const INVALID_NAME_CHARS = /[/\\:*?"<>|]/
const CONTROL_CHARS = /\p{Cc}/u
const RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
])
const encoder = new TextEncoder()
export const byteLength = (value: string) => encoder.encode(value).length
export const cleanText = (value: unknown) => typeof value === 'string' ? value.trim() : ''

export type AssetFields = { library: string; barcode: string; name: string }
export type ProjectFields = { code: string; barcode: string; details: string }
export type Draft = ProjectFields & { version: number; template: Template }
export type FieldIssue = { field: string; message: string }

export function normalizeAssetFields(input: Partial<AssetFields>): AssetFields {
  return {
    library: cleanText(input.library),
    barcode: cleanText(input.barcode),
    name: cleanText(input.name),
  }
}

export function normalizeHostConfig(input: Partial<HostConfig>): HostConfig {
  const raw = cleanText(input.url) || HOST_SPEC.defaultUrl
  let url = raw.replace(/\/$/, '')
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') url = parsed.origin
  } catch {
    // 保留原始输入，交给 validateHostConfig 给出明确错误。
  }
  return {
    url,
    credential: typeof input.credential === 'string' ? input.credential : '',
  }
}

export function validateHostConfig(input: Partial<HostConfig>): FieldIssue[] {
  const url = cleanText(input.url)
  if (!url) return [{ field: 'url', message: '请输入主机地址' }]
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return [{ field: 'url', message: '请输入 HTTP 或 HTTPS 地址' }]
    }
  } catch {
    return [{ field: 'url', message: '请输入有效的网址，例如 http://192.168.1.10:8787' }]
  }
  return []
}

export function hasHostConfig(storage: Pick<Storage, 'getItem'> = localStorage) {
  return Boolean(storage.getItem(STORAGE_KEYS.host))
}

export function loadHostConfig(storage: Pick<Storage, 'getItem'> = localStorage): HostConfig {
  return normalizeHostConfig({
    url: storage.getItem(STORAGE_KEYS.host) || HOST_SPEC.defaultUrl,
    credential: storage.getItem(STORAGE_KEYS.token) || '',
  })
}

export function saveHostConfig(config: Partial<HostConfig>, storage: Pick<Storage, 'setItem'> = localStorage): HostConfig {
  const issue = validateHostConfig(config)[0]
  if (issue) throw new Error(issue.message)
  const normalized = normalizeHostConfig(config)
  storage.setItem(STORAGE_KEYS.host, normalized.url)
  storage.setItem(STORAGE_KEYS.token, normalized.credential)
  return normalized
}

export function normalizeDraft(input: Draft): Draft {
  return { ...input, ...normalizeProjectFields(input), template: normalizeTemplate(input.template || createEmptyTemplate()) }
}

export function loadDraft(storage: Pick<Storage, 'getItem'> = localStorage): Draft | null {
  try {
    const raw = JSON.parse(storage.getItem(STORAGE_KEYS.draft) || 'null')
    return raw ? normalizeDraft(raw) : null
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(STORAGE_KEYS.draft, JSON.stringify(normalizeDraft(draft)))
}

export function clearDraft(storage: Pick<Storage, 'removeItem'> = localStorage) {
  storage.removeItem(STORAGE_KEYS.draft)
}

export function normalizeProjectFields(input: Partial<ProjectFields>): ProjectFields {
  return {
    code: cleanText(input.code),
    barcode: cleanText(input.barcode),
    details: cleanText(input.details),
  }
}

export function validFilePart(value: string): boolean {
  if (!value || byteLength(value) > 100 || value === '.' || value === '..') return false
  if (/[ .]$/.test(value) || CONTROL_CHARS.test(value) || INVALID_NAME_CHARS.test(value)) return false
  return !RESERVED_NAMES.has((value.split('.')[0] || '').toUpperCase())
}

export function validateAssetFields(fields: AssetFields): FieldIssue[] {
  const issues: FieldIssue[] = []
  const invalid = (key: string, label: string, extra = '') => issues.push({ field: key, message: `${label}无效${extra}：不能包含 / \\ : * ? " < > | 等字符，不能以空格或点结尾，且不超过 ${ASSET_FIELDS[key as keyof typeof ASSET_FIELDS].maxBytes} 字节` })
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

const isLayerRole = (value: unknown): value is Layer['role'] =>
  value === 'main' || value === 'gift' || value === 'text'

const finiteOr = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

export function createEmptyTemplate(): Template {
  return {
    layers: [],
    mode: 'main',
    format: 'jpg',
    size: TEMPLATE_SPEC.size.default,
    jpgSize: TEMPLATE_SPEC.jpgSize.default,
  }
}

export function createTextLayer(id: string): Layer {
  return {
    id,
    role: 'text',
    x: 80,
    y: 650,
    width: 640,
    height: 84,
    rotation: 0,
    text: '输入文字',
    fontSize: LAYER_FIELDS.fontSize.default,
    color: LAYER_FIELDS.color.default,
  }
}

export function normalizeLayer(layer: Layer): Layer {
  const role = isLayerRole(layer.role) ? layer.role : 'gift'
  const out: Layer = {
    id: typeof layer.id === 'string' ? layer.id : '',
    role,
    x: finiteOr(layer.x, 0),
    y: finiteOr(layer.y, 0),
    width: finiteOr(layer.width, 0),
    height: finiteOr(layer.height, 0),
    rotation: finiteOr(layer.rotation, 0),
  }
  if (typeof layer.assetId === 'string') out.assetId = cleanText(layer.assetId)
  if (typeof layer.text === 'string') out.text = layer.text
  if (layer.fontSize !== undefined) out.fontSize = finiteOr(layer.fontSize, 0)
  if (typeof layer.color === 'string') out.color = layer.color
  if (role === 'text') {
    out.text ??= ''
    out.fontSize ??= LAYER_FIELDS.fontSize.default
    out.color = out.color || LAYER_FIELDS.color.default
  }
  return out
}

export function normalizeTemplate(template: Template): Template {
  return {
    layers: Array.isArray(template.layers) ? template.layers.map(normalizeLayer) : [],
    mode: isLayerRole(template.mode) ? template.mode : 'main',
    format: template.format === 'png' ? 'png' : 'jpg',
    size: finiteOr(template.size, TEMPLATE_SPEC.size.default),
    jpgSize: finiteOr(template.jpgSize ?? TEMPLATE_SPEC.jpgSize.default, TEMPLATE_SPEC.jpgSize.default),
  }
}

export function templateOutputSize(template: Template): number {
  return template.format === 'jpg'
    ? (template.jpgSize ?? TEMPLATE_SPEC.jpgSize.default)
    : template.size
}

export function validExportSize(format: string, size: number): boolean {
  if (!Number.isInteger(size)) return false
  if (format === 'jpg') return size >= EXPORT_SPEC.jpg.min && size <= EXPORT_SPEC.jpg.max
  if (format === 'png') return size >= EXPORT_SPEC.png.min && size <= EXPORT_SPEC.png.max
  return false
}

export function validateTemplate(template: Template): FieldIssue[] {
  const issues: FieldIssue[] = []
  if (!Array.isArray(template.layers)) return [{ field: 'layers', message: '图层列表无效' }]
  if (template.layers.length > TEMPLATE_SPEC.maxLayers) issues.push({ field: 'layers', message: `图层数量不能超过 ${TEMPLATE_SPEC.maxLayers}` })
  if (!isLayerRole(template.mode)) issues.push({ field: 'mode', message: '版式模式无效' })
  const mainCount = template.layers.filter(l => l.role === 'main').length
  if (mainCount !== 1) issues.push({ field: 'layers', message: mainCount === 0 ? '请先在左侧素材栏点击素材，添加主产品' : '模板只能包含一个主产品' })
  const ids = new Set<string>()
  for (const layer of template.layers) {
    if (!layer.id) issues.push({ field: 'id', message: '图层 ID 不能为空' })
    else if (ids.has(layer.id)) issues.push({ field: 'id', message: '图层 ID 重复' })
    ids.add(layer.id)
    const numeric = [layer.x, layer.y, layer.width, layer.height, layer.rotation]
    if (!numeric.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= TEMPLATE_SPEC.maxCoordinate)) {
      issues.push({ field: 'geometry', message: '图层坐标无效' })
    }
    if (!(typeof layer.width === 'number' && layer.width > 0 && typeof layer.height === 'number' && layer.height > 0)) {
      issues.push({ field: 'geometry', message: '图层宽高必须大于 0' })
    }
    if (!isLayerRole(layer.role)) issues.push({ field: 'role', message: '图层类型无效' })
    if (layer.role === 'text') {
      if (!(typeof layer.text === 'string' && [...layer.text].length <= TEMPLATE_SPEC.textMaxChars)) {
        issues.push({ field: 'text', message: `文字不能超过 ${TEMPLATE_SPEC.textMaxChars} 字` })
      }
      if (!(typeof layer.fontSize === 'number' && Number.isFinite(layer.fontSize) && layer.fontSize >= LAYER_FIELDS.fontSize.min && layer.fontSize <= LAYER_FIELDS.fontSize.max)) {
        issues.push({ field: 'fontSize', message: '字号无效' })
      }
    } else if (!layer.assetId) {
      issues.push({ field: 'assetId', message: '缺少素材' })
    }
  }
  if (template.format !== 'jpg' && template.format !== 'png') {
    issues.push({ field: 'format', message: '输出格式无效' })
  } else if (!(Number.isInteger(template.size) && template.size >= TEMPLATE_SPEC.size.min && template.size <= TEMPLATE_SPEC.size.max)) {
    issues.push({ field: 'size', message: '输出设置无效' })
  }
  if (template.jpgSize !== undefined && !(Number.isInteger(template.jpgSize) && template.jpgSize >= TEMPLATE_SPEC.jpgSize.min && template.jpgSize <= TEMPLATE_SPEC.jpgSize.max)) {
    issues.push({ field: 'jpgSize', message: '白底图边长须为 100–2000 的整数' })
  }
  return issues
}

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

export function normalizeExportRequest(input: ExportRequest): ExportRequest {
  return {
    code: normalizeProjectFields({ code: input.code }).code,
    version: finiteOr(input.version, 0),
    requestId: cleanText(input.requestId),
    format: input.format === 'png' ? 'png' : 'jpg',
    size: finiteOr(input.size, 0),
  }
}

export function validateExportRequest(input: ExportRequest): FieldIssue[] {
  const issues: FieldIssue[] = []
  if (!normalizeProjectFields({ code: input.code }).code) issues.push({ field: 'code', message: '请填写商品编码' })
  if (!(Number.isInteger(input.version) && input.version > 0)) issues.push({ field: 'version', message: '模板版本无效' })
  if (!cleanText(input.requestId)) issues.push({ field: 'requestId', message: '请求 ID 不能为空' })
  if (input.format !== 'jpg' && input.format !== 'png') issues.push({ field: 'format', message: '输出格式无效' })
  else if (!validExportSize(input.format, input.size)) issues.push({ field: 'size', message: '输出规格无效' })
  return issues
}

export function normalizeVersionSnapshot(input: VersionSnapshot): VersionSnapshot {
  return {
    code: normalizeProjectFields({ code: input.code }).code,
    version: finiteOr(input.version, 0),
    template: normalizeTemplate(input.template),
  }
}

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

export const FIELD_GUIDES: Record<FieldKey, FieldGuide> = {
  productCode: {
    domId: 'product-code',
    panel: 'right-info',
    label: PROJECT_FIELDS.code.label,
    location: '右侧「商品信息」',
    message: '请先在右侧「商品信息」中填写商品编码',
    placeholder: PROJECT_FIELDS.code.placeholder,
    required: PROJECT_FIELDS.code.required,
  },
  mainProduct: {
    domId: 'asset-grid',
    panel: 'left-assets',
    label: '主产品',
    location: '左侧素材栏',
    message: '请先在左侧素材栏点击素材，添加主产品',
  },
}

// 等界面展开后，把对应字段滚动到可见位置并聚焦。
export function revealField(key: FieldKey) {
  const { domId } = FIELD_GUIDES[key]
  window.setTimeout(() => {
    const el = document.getElementById(domId)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.focus()
      el.select()
    }
  }, 80)
}