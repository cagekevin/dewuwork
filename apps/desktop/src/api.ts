import { useEffect, useState } from 'react'
import { loadHostConfig, normalizeHostConfig } from './entities'
import type { HostConfig } from './entities'
import { demoApi, demoMode } from './demo'
async function fetchHost(config: HostConfig, path: string, options?: RequestInit) {
  try {
    return await fetch(config.url + '/api' + path, { ...options, headers: { 'Content-Type': 'application/json', 'x-dewu-token': config.credential, ...options?.headers } })
  } catch {
    throw new Error('无法连接主机，请检查主机地址、端口和局域网连接')
  }
}
export async function request(path: string, options?: RequestInit) {
  return fetchHost(loadHostConfig(), path, options)
}
export async function testHostConfig(config: HostConfig) {
  const normalized = normalizeHostConfig(config)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetchHost(normalized, '/health', { signal: controller.signal })
    const data = await response.json().catch(() => ({}))
    if (response.status === 401) throw new Error('访问凭据无效，请检查访问凭据')
    if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : '主机返回错误（' + response.status + '）')
    return true
  } catch (e) {
    if (controller.signal.aborted) throw new Error('连接超时，请检查主机地址、端口和防火墙')
    throw e
  } finally {
    clearTimeout(timer)
  }
}
/** 保存模板时主机上已有更新版本（HTTP 409）。由界面弹出版本冲突对话框处理，不走普通错误提示。 */
export class VersionConflictError extends Error {}
export const isVersionConflict = (e: unknown) =>
  e instanceof VersionConflictError || (e instanceof Error && e.message.includes('版本冲突'))
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  if (demoMode) return await demoApi(path,options) as T
  const response = await request(path, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const serverMessage = typeof data?.error === 'string' ? data.error : ''
    if (response.status === 409 && (!serverMessage || serverMessage.includes('商品'))) {
      throw new VersionConflictError('其他人已保存此商品的新版本')
    }
    throw new Error(serverMessage || '请求失败')
  }
  return data as T
}
const cache = new Map<string, Promise<string>>()
export function imageUrl(path: string): Promise<string> {
  if (path.startsWith('/demo/') || path.startsWith('data:')) return Promise.resolve(path)
  const config = loadHostConfig()
  const key = config.url + '|' + config.credential + '|' + path
  if (!cache.has(key)) cache.set(key, request(path.replace(/^\/api/, '')).then(async r => {
    if (!r.ok) throw new Error('图片读取失败')
    return URL.createObjectURL(await r.blob())
  }).catch(e => { cache.delete(key); throw e }))
  return cache.get(key)!
}
export function useImageUrl(path?: string) {
  const [url,setUrl] = useState('')
  useEffect(() => {
    let active=true
    if (!path) { setUrl(''); return }
    imageUrl(path).then(u=>{if(active)setUrl(u)}).catch(()=>{if(active)setUrl('')})
    return()=>{active=false}
  },[path])
  return url
}
