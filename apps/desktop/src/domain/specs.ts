// 领域字段、默认值和长度限制的唯一规范。
export const ASSET_FIELDS = {
  library: { key: 'library', label: '品牌素材库', placeholder: '输入品牌或素材库名称', required: true, maxBytes: 100 },
  barcode: { key: 'barcode', label: '条码', placeholder: '输入条码（选填）', required: false, maxBytes: 100 },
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