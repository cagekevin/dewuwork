import type { FieldIssue, Layer, Template } from './types.ts'
import { LAYER_FIELDS, TEMPLATE_SPEC } from './specs.ts'
import { cleanText, finiteOr } from './shared.ts'

export const isLayerRole = (value: unknown): value is Layer['role'] =>
  value === 'main' || value === 'gift' || value === 'text'

/** 调整图层顺序：把 id 移到 targetId 的上方（above，数组中更靠后/显示在上层）或下方（below）；位置不变或无效时返回原数组。 */
export function moveLayerTo(layers: Layer[], id: string, targetId: string, placement: 'above' | 'below'): Layer[] {
  if (id === targetId) return layers
  const from = layers.findIndex(l => l.id === id)
  if (from < 0 || !layers.some(l => l.id === targetId)) return layers
  const next = [...layers]
  const [moved] = next.splice(from, 1)
  const anchor = next.findIndex(l => l.id === targetId)
  const insertAt = anchor + (placement === 'above' ? 1 : 0)
  if (insertAt === from) return layers
  next.splice(insertAt, 0, moved)
  return next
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