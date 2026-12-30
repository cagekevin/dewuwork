import type { ExportRequest, FieldIssue, Template, VersionSnapshot } from './types.ts'
import { EXPORT_SPEC } from './specs.ts'
import { cleanText, finiteOr } from './shared.ts'
import { normalizeProjectFields } from './fields.ts'
import { normalizeTemplate } from './template.ts'

export function validExportSize(format: string, size: number): boolean {
  if (!Number.isInteger(size)) return false
  if (format === 'jpg') return size >= EXPORT_SPEC.jpg.min && size <= EXPORT_SPEC.jpg.max
  if (format === 'png') return size >= EXPORT_SPEC.png.min && size <= EXPORT_SPEC.png.max
  return false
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

// 兼容旧服务只返回 Template 的响应，也接受新的 VersionSnapshot 响应。
export function normalizeVersionResponse(raw: VersionSnapshot | Template, code: string, version: number): VersionSnapshot {
  if (!raw) throw new Error('模板版本不存在')
  if ('template' in raw && raw.template) return normalizeVersionSnapshot(raw as VersionSnapshot)
  return normalizeVersionSnapshot({ code, version, template: raw as Template })
}