import type { FieldGuide, FieldKey } from './types.ts'
import { PROJECT_FIELDS } from './specs.ts'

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