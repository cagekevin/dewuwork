import { api } from './api'
import {
  normalizeAssetRecord,
  normalizeExportRecord,
  normalizeExportRequest,
  normalizeProjectFields,
  normalizeProjectRecord,
  normalizeTemplate,
  normalizeVersionResponse,
  validateExportRequest,
} from './entities'
import type { Asset, AssetFields, ExportRecord, ExportRequest, Product, ProjectFields, Template, VersionSnapshot } from './entities'

// 领域原语读写后端的唯一出口：请求路径、请求体、返回记录规范化都在这里。
export const studioApi = {
  listAssets: async () => (await api<Asset[]>('/assets')).map(normalizeAssetRecord),
  importAsset: async (fields: AssetFields, data: string, mime: string) =>
    normalizeAssetRecord(await api<Asset>('/assets/import', {
      method: 'POST',
      body: JSON.stringify({ library: fields.library, barcode: fields.barcode, name: fields.name, data, mime }),
    })),
  renameAsset: async (id: string, fields: Pick<AssetFields, 'barcode' | 'name'>) =>
    normalizeAssetRecord(await api<Asset>('/assets/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: JSON.stringify({ barcode: fields.barcode, name: fields.name }),
    })),
  deleteAsset: (id: string) => api('/assets/' + encodeURIComponent(id), { method: 'DELETE' }),
  scanAssets: () => api('/assets/scan', { method: 'POST' }),

  getProject: async (code: string) => {
    const product = await api<Product | null>('/products?code=' + encodeURIComponent(code))
    return product ? normalizeProjectRecord(product) : null
  },
  findProjects: async (query: string) => (await api<Product[]>('/products?q=' + encodeURIComponent(query))).map(normalizeProjectRecord),
  saveTemplate: (fields: ProjectFields & { version: number; template: Template }) => {
    const payload = {
      ...normalizeProjectFields(fields),
      version: fields.version,
      template: normalizeTemplate(fields.template),
    }
    return api<{ version: number }>('/template', { method: 'PUT', body: JSON.stringify(payload) })
  },
  renameProject: async (code: string, newCode: string) => {
    const result = await api<{ code: string }>('/products/rename', {
      method: 'POST',
      body: JSON.stringify({
        code: normalizeProjectFields({ code }).code,
        newCode: normalizeProjectFields({ code: newCode }).code,
      }),
    })
    return { code: normalizeProjectFields({ code: result.code }).code }
  },
  getVersion: async (code: string, version: number) => {
    const targetCode = normalizeProjectFields({ code }).code
    const raw = await api<VersionSnapshot | Template>(
      '/template/version?code=' + encodeURIComponent(targetCode) + '&version=' + version,
    )
    return normalizeVersionResponse(raw, targetCode, version)
  },

  listExports: async (query: string) =>
    (await api<ExportRecord[]>('/exports?q=' + encodeURIComponent(query))).map(normalizeExportRecord),
  exportImage: async (input: ExportRequest) => {
    const normalized = normalizeExportRequest(input)
    const issue = validateExportRequest(normalized)[0]
    if (issue) throw new Error(issue.message)
    return api<{ url: string }>('/exports', {
      method: 'POST',
      body: JSON.stringify(normalized),
    })
  },
}