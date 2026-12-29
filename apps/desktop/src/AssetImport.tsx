import { useEffect, useRef, useState } from 'react'
import { Clipboard, FolderOpen, FolderPlus, Upload, X } from 'lucide-react'
import { api } from './api'
import type { Asset } from './types'

type Pending = { id: string; file: File; preview: string; barcode: string; name: string }
const supported = (f: File) => ['image/png','image/jpeg','image/webp'].includes(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)
function dataUrl(file: File): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

export function AssetImport({ open, canOpen, onOpen, onClose, onImported, defaultLibrary }: {
  open: boolean; canOpen: boolean; onOpen: () => void; onClose: () => void
  onImported: (assets: Asset[]) => Promise<void>; defaultLibrary: string
}) {
  const [items,setItems] = useState<Pending[]>([])
  const [library,setLibrary] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(() => { if (open) setLibrary(v=>v||defaultLibrary) }, [open, defaultLibrary])
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  const append = (files: File[]) => {
    if (!files.length) return
    const accepted = files.filter(f => supported(f) && f.size <= 16*1024*1024)
    if (accepted.length !== files.length) setError('已跳过不支持或超过 16 MB 的图片')
    else setError('')
    if (!accepted.length) return
    if (!open) { setLibrary(defaultLibrary); onOpen() }
    setItems(old => [...old,...accepted.map(file => {
      const stem = file.name.replace(/\.[^.]+$/, '')
      const split = stem.indexOf('_')
      const preview = URL.createObjectURL(file)
      urls.current.add(preview)
      return { id: crypto.randomUUID(), file, preview,
        barcode: split > 0 ? stem.slice(0,split) : '',
        name: split > 0 ? stem.slice(split+1) : /^(image|clipboard|粘贴图片)(-?\d*)?$/i.test(stem) ? '粘贴图片' : stem }
    })])
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (!canOpen && !open || busy) return
      const files = Array.from(e.clipboardData?.items || []).filter(i=>i.kind==='file' && i.type.startsWith('image/')).flatMap(i=>{const f=i.getAsFile();return f?[f]:[]})
      if (files.length) { e.preventDefault(); append(files) }
    }
    const drag = (e: DragEvent) => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault() }
    const drop = (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return
      e.preventDefault()
      if ((canOpen || open) && !busy) append(Array.from(e.dataTransfer?.files || []))
    }
    window.addEventListener('paste',paste); window.addEventListener('dragover',drag); window.addEventListener('drop',drop)
    return () => {window.removeEventListener('paste',paste);window.removeEventListener('dragover',drag);window.removeEventListener('drop',drop)}
  })
  useEffect(() => () => { urls.current.forEach(url=>URL.revokeObjectURL(url)) }, [])
  const clear = () => {
    urls.current.forEach(url=>URL.revokeObjectURL(url)); urls.current.clear()
    setItems([]);setError('');setLibrary('');onClose()
  }
  const remove = (item: Pending) => {
    URL.revokeObjectURL(item.preview);urls.current.delete(item.preview)
    setItems(old=>old.filter(i=>i.id!==item.id))
  }
  const change = (id: string, patch: Partial<Pending>) => setItems(old=>old.map(i=>i.id===id?{...i,...patch}:i))
  const pasteButton = async () => {
    try {
      const clipboard = await navigator.clipboard.read()
      const files: File[] = []
      for (const item of clipboard) {
        const type = item.types.find(t=>['image/png','image/jpeg','image/webp'].includes(t))
        if (type) { const blob=await item.getType(type);files.push(new File([blob],'粘贴图片.'+type.split('/')[1],{type})) }
      }
      if (!files.length) setError('剪贴板没有图片，可直接按 Command/Ctrl + V')
      else append(files)
    } catch { setError('无法读取剪贴板，请按 Command/Ctrl + V 粘贴图片') }
  }
  const submit = async () => {
    if (!library.trim() || !items.length || items.some(i=>!i.barcode.trim() || !i.name.trim())) {
      setError('请填写品牌、每张图片的条码和名称');return
    }
    setBusy(true);setError('')
    const done: Asset[] = []
    try {
      for (const item of items) {
        const data = (await dataUrl(item.file)).split(',')[1]
        const asset = await api<Asset>('/assets/import',{method:'POST',body:JSON.stringify({library,barcode:item.barcode,name:item.name,data,mime:item.file.type})})
        done.push(asset);remove(item)
      }
    } catch (e) { setError(String(e)) }
    finally {
      if (done.length) {
        try { await onImported(done) } catch (e) { setError(String(e)) }
      }
      setBusy(false)
    }
    if (done.length === items.length) clear()
  }
  if (!open) return null
  return <div className="overlay"><section className="dialog importDialog" role="dialog" aria-modal="true" aria-label="导入素材">
    <div className="between"><h2>导入素材</h2><button disabled={busy} onClick={clear} title="关闭"><X size={17}/></button></div>
    <p>选择图片、粘贴或拖入文件。素材将保存到主机素材库，之后可手动添加到画布。</p>
    <div className="importActions">
      <button onClick={()=>input.current?.click()} disabled={busy}><FolderOpen size={16}/>选择图片</button>
      <button onClick={()=>void pasteButton()} disabled={busy}><Clipboard size={16}/>粘贴图片</button>
      <button onClick={()=>folder.current?.click()} disabled={busy}><FolderPlus size={16}/>选择文件夹</button>
    </div>
    <p className="dropHint"><Upload size={14}/> 也可将图片拖入窗口，或按 Command / Ctrl + V 粘贴。</p>
    <input ref={el=>{folder.current=el;if(el)el.setAttribute('webkitdirectory','')}} type="file" multiple hidden onChange={e=>{append(Array.from(e.target.files||[]));e.target.value=''}}/>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e=>{append(Array.from(e.target.files||[]));e.target.value=''}}/>
    <label>品牌素材库<input value={library} onChange={e=>setLibrary(e.target.value)} placeholder="输入品牌或素材库名称" disabled={busy}/></label>
    <div className="importItems">{items.map(item=><div className="importItem" key={item.id}>
      <img src={item.preview} alt="图片预览"/>
      <label>条码<input value={item.barcode} onChange={e=>change(item.id,{barcode:e.target.value})} disabled={busy}/></label>
      <label>名称<input value={item.name} onChange={e=>change(item.id,{name:e.target.value})} disabled={busy}/></label>
      <button title="移除" disabled={busy} onClick={()=>remove(item)}><X size={15}/></button>
    </div>)}</div>
    {error&&<p className="importError">{error}</p>}
    <button className="primary" disabled={busy||!items.length} onClick={()=>void submit()}>{busy?'正在导入…':'保存到素材库'}</button>
  </section></div>
}
