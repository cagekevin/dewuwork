import type { Draft, FieldIssue, HostConfig } from './types.ts'
import { HOST_SPEC, STORAGE_KEYS } from './specs.ts'
import { cleanText } from './shared.ts'
import { normalizeProjectFields } from './fields.ts'
import { createEmptyTemplate, normalizeTemplate } from './template.ts'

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