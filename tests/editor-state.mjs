import assert from 'node:assert/strict'
import { useEditor } from '../apps/desktop/src/store.ts'
import { createEmptyTemplate, createTextLayer, normalizeExportRequest, normalizeHostConfig, normalizeTemplate, normalizeVersionSnapshot, templateOutputSize, validateExportRequest, validateHostConfig, validateTemplate, validExportSize } from '../apps/desktop/src/entities.ts'

const layer = { id: 'main', assetId: 'demo-0', role: 'main', x: 10, y: 20, width: 100, height: 100, rotation: 0 }
const initial = { ...createEmptyTemplate(), layers: [layer] }
const state = () => useEditor.getState()

state().update(initial, false)
assert.equal(state().dirty, false)
state().patch('main', { x: 50, width: 140 })
assert.equal(state().dirty, true)
assert.equal(state().template.layers[0].x, 50)
assert.equal(state().history.length, 1)
state().setDirty(false)
state().undo()
assert.equal(state().dirty, true)
assert.equal(state().template.layers[0].x, 10)
state().setDirty(false)
state().redo()
assert.equal(state().dirty, true)
assert.equal(state().template.layers[0].width, 140)
state().update(createEmptyTemplate(), false)
assert.equal(state().dirty, false)
assert.equal(state().history.length, 0)
assert.equal(state().future.length, 0)

const normalized = normalizeTemplate({ ...createEmptyTemplate(), layers: [{ ...layer }, createTextLayer('text-1')], format: 'jpg' })
assert.equal(normalized.jpgSize, 800)
assert.equal(templateOutputSize(normalized), 800)
assert.equal(validateTemplate(normalized).length, 0)
assert.equal(validExportSize('jpg', 1200), true)
assert.equal(validExportSize('jpg', 2001), false)
assert.equal(validExportSize('png', 600), true)
assert.ok(validateTemplate({ ...createEmptyTemplate(), layers: [] }).length > 0)
assert.ok(validateTemplate({ ...normalized, layers: normalized.layers.map(l => l.role === 'text' ? { ...l, fontSize: 2 } : l) }).length > 0)
assert.equal(validateExportRequest(normalizeExportRequest({ code: ' SKU-1 ', version: 1, requestId: 'req-1', format: 'png', size: 400 })).length, 0)
assert.ok(validateExportRequest(normalizeExportRequest({ code: 'SKU-1', version: 1, requestId: 'req-1', format: 'png', size: 700 })).length > 0)
assert.equal(normalizeHostConfig({ url: 'http://127.0.0.1:8787/', credential: 'token' }).url, 'http://127.0.0.1:8787')
assert.ok(validateHostConfig({ url: 'ftp://127.0.0.1:8787' }).length > 0)
assert.equal(normalizeVersionSnapshot({ code: 'SKU-1', version: 2, template: normalized }).version, 2)
console.log('通过画布修改、草稿标记、撤销重做、模板校验和输出尺寸测试')
