import { useEffect, useState } from 'react'
import { demoApi, demoMode } from './demo'
const defaultHost = 'http://127.0.0.1:8787'
export const host = () => (localStorage.getItem('dewu.host') || defaultHost).replace(/\/$/, '')
export const token = () => localStorage.getItem('dewu.token') || ''
export function setHost(url: string, credential: string) {
  const parsed = new URL(url)
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('请输入 HTTP 或 HTTPS 地址')
  localStorage.setItem('dewu.host', parsed.origin)
  localStorage.setItem('dewu.token', credential)
}
export async function request(path: string, options?: RequestInit) {
  return fetch(host() + '/api' + path, { ...options, headers: { 'Content-Type': 'application/json', 'x-dewu-token': token(), ...options?.headers } })
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  if (demoMode) return await demoApi(path,options) as T
  const response = await request(path, options)
  const data = await response.json()
  if (!response.ok) throw new Error(response.status === 409 ? '版本冲突，其他人已保存此商品。草稿已保留，请先复制草稿或重新加载。' : data.error || '请求失败')
  return data as T
}
const cache = new Map<string, Promise<string>>()
export function imageUrl(path: string): Promise<string> {
  if (path.startsWith('/demo/') || path.startsWith('data:')) return Promise.resolve(path)
  const key = host() + '|' + token() + '|' + path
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
