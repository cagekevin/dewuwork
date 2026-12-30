import { useEffect, useState } from 'react'
import { loadHostConfig } from './entities'
import { demoApi, demoMode } from './demo'
export async function request(path: string, options?: RequestInit) {
  const config = loadHostConfig()
  try {
    return await fetch(config.url + '/api' + path, { ...options, headers: { 'Content-Type': 'application/json', 'x-dewu-token': config.credential, ...options?.headers } })
  } catch {
    throw new Error('无法连接主机，请检查主机地址、端口和局域网连接')
  }
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  if (demoMode) return await demoApi(path,options) as T
  const response = await request(path, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const serverMessage = typeof data?.error === 'string' ? data.error : ''
    if (response.status === 409 && (!serverMessage || serverMessage.includes('商品'))) {
      throw new Error('版本冲突，其他人已保存此商品。草稿已保留，请先复制草稿或重新加载。')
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
