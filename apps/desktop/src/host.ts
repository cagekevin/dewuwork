import { invoke } from '@tauri-apps/api/core'
import type { HostStatus } from './entities'

// 与 Rust 侧 src-tauri/src/host.rs 的三个命令一一对应，是前端访问主机模式的唯一出口。

export function hostSupported() {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function hostStatus(): Promise<HostStatus | null> {
  if (!hostSupported()) return null
  try {
    return await invoke<HostStatus>('host_status')
  } catch {
    return null
  }
}

export async function hostEnable(): Promise<HostStatus> {
  return invoke<HostStatus>('host_enable')
}

export async function hostDisable(): Promise<HostStatus> {
  return invoke<HostStatus>('host_disable')
}

export function hostShareAddress(status: HostStatus) {
  const address = status.lanUrls[0] || `http://<本机局域网IP>:${status.port}`
  return address
}

export function hostShareText(status: HostStatus) {
  return `得物工作台共享主机\n主机地址：${hostShareAddress(status)}\n访问凭据：${status.token}`
}
