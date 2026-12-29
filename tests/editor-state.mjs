import assert from 'node:assert/strict'
import { emptyTemplate, useEditor } from '../apps/desktop/src/store.ts'

const layer = { id: 'main', role: 'main', x: 10, y: 20, width: 100, height: 100, rotation: 0 }
const initial = { ...emptyTemplate(), layers: [layer] }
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
state().update(emptyTemplate(), false)
assert.equal(state().dirty, false)
assert.equal(state().history.length, 0)
assert.equal(state().future.length, 0)
console.log('通过画布修改、草稿标记、撤销重做和加载重置测试')
