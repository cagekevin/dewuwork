import assert from 'node:assert/strict'
import {
  createEmptyTemplate,
  createTextLayer,
  normalizeAssetRecord,
  normalizeExportRecord,
  normalizeProjectRecord,
  normalizeTemplate,
  normalizeVersionResponse,
  normalizeVersionSnapshot,
  templateOutputSize,
  validateAssetFields,
} from '../apps/desktop/src/entities.ts'

const mainLayer = { id: 'main', assetId: 'demo-0', role: 'main', x: 10, y: 20, width: 100, height: 100, rotation: 0 }
const legacyTemplate = {
  layers: [mainLayer, createTextLayer('text-1')],
  mode: 'main',
  format: 'jpg',
  // 旧版本没有 jpgSize 字段，进入新界面时应补齐默认白底图边长。
}
const expectedTemplate = normalizeTemplate({ ...createEmptyTemplate(), layers: legacyTemplate.layers })
assert.equal(expectedTemplate.jpgSize, 800)
assert.equal(templateOutputSize(expectedTemplate), 800)

// 新协议：{ code, version, template }
const snapshot = { code: ' SKU-001 ', version: 2, template: legacyTemplate }
const fromSnapshot = normalizeVersionResponse(snapshot, 'SKU-001', 2)
assert.equal(fromSnapshot.code, 'SKU-001')
assert.equal(fromSnapshot.version, 2)
assert.equal(fromSnapshot.template.jpgSize, 800)
assert.deepEqual(fromSnapshot, normalizeVersionSnapshot({ code: 'SKU-001', version: 2, template: expectedTemplate }))

// 旧协议：服务端直接返回 Template，客户端用请求参数补齐版本快照。
const fromLegacy = normalizeVersionResponse(legacyTemplate, 'SKU-001', 2)
assert.deepEqual(fromLegacy, fromSnapshot)

// 项目记录兼容旧模板结构，并在统一出口完成字段规范化。
const project = normalizeProjectRecord({
  code: ' SKU-001 ',
  barcode: ' 690 ',
  details: ' 测试商品 ',
  version: 2,
  template: legacyTemplate,
})
assert.equal(project.code, 'SKU-001')
assert.equal(project.barcode, '690')
assert.equal(project.details, '测试商品')
assert.equal(project.template?.jpgSize, 800)

const asset = normalizeAssetRecord({ id: 'a-1', library: ' 品牌库 ', barcode: ' 690 ', name: ' 主图 ', url: '/api/files/a-1', archived: false })
assert.deepEqual({ library: asset.library, barcode: asset.barcode, name: asset.name }, { library: '品牌库', barcode: '690', name: '主图' })

// 素材条码选填：留空通过校验，填写时仍按文件命名规则校验。
assert.deepEqual(validateAssetFields({ library: '品牌库', barcode: '', name: '无条码素材' }), [])
assert.equal(validateAssetFields({ library: '品牌库', barcode: 'bad_id', name: '素材' })[0]?.field, 'barcode')
assert.equal(validateAssetFields({ library: '品牌库', barcode: '690', name: '' })[0]?.field, 'name')

const record = normalizeExportRecord({ id: 'e-1', code: ' SKU-001 ', barcode: ' 690 ', details: ' 测试商品 ', version: 2, format: 'jpg', size: 800, url: '/api/exports/e-1' })
assert.equal(record.code, 'SKU-001')
assert.equal(record.barcode, '690')
assert.equal(record.details, '测试商品')
assert.equal(record.format, 'jpg')

console.log('通过新旧版本快照、项目/素材/导出记录兼容与字段规范化契约测试')