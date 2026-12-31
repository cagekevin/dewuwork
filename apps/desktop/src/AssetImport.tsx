import { useEffect, useRef, useState } from 'react'
import { Clipboard, FolderOpen, FolderPlus, Upload, X } from 'lucide-react'
import { ASSET_FIELDS, normalizeAssetFields, validateAssetFields } from './entities'
import { ComboBox } from './Dropdown'
import type { Asset } from './entities'
import { studioApi } from './studioApi'

type Pending = { id: string; file: File; preview: string; barcode: string; name: string }
const supported = (f: File) => ['image/png','image/jpeg','image/webp'].includes(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)
const errText = (e: unknown) => e instanceof Error ? e.message : String(e)
function dataUrl(file: File): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

export function AssetImport({ open, canOpen, onOpen, onClose, onImported, defaultLibrary, libraries }: {
  open: boolean; canOpen: boolean; onOpen: () => void; onClose: () => void
  onImported: (assets: Asset[]) => Promise<void>; defaultLibrary: string; libraries: string[]
}) {
  const [items,setItems] = useState<Pending[]>([])
  const [library,setLibrary] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [itemErrors,setItemErrors] = useState<Record<string,string>>({})
  const rows = useRef(new Map<string,HTMLDivElement>())
  useEffect(() => { if (open) setLibrary(v=>v||defaultLibrary) }, [open, defaultLibrary])
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  const append = (files: File[], pasted = false) => {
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
      const generic = pasted && /^(image|clipboard|粘贴图片)(-?\d*)?$/i.test(stem)
      return { id: crypto.randomUUID(), file, preview,
        barcode: split > 0 ? stem.slice(0,split) : '',
        name: split > 0 ? stem.slice(split+1) : generic ? '粘贴图片' : stem || '未命名素材' }
    })])
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (!canOpen && !open || busy) return
      const files = Array.from(e.clipboardData?.items || []).filter(i=>i.kind==='file' && i.type.startsWith('image/')).flatMap(i=>{const f=i.getAsFile();return f?[f]:[]})
      if (files.length) { e.preventDefault(); append(files, true) }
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
    setItems([]);setError('');setItemErrors({});setLibrary('');onClose()
  }
  const remove = (item: Pending) => {
    URL.revokeObjectURL(item.preview);urls.current.delete(item.preview)
    setItems(old=>old.filter(i=>i.id!==item.id))
    setItemErrors(old=>{if(!(item.id in old))return old;const next={...old};delete next[item.id];return next})
  }
  const change = (id: string, patch: Partial<Pending>) => {
    setItems(old=>old.map(i=>i.id===id?{...i,...patch}:i))
    setItemErrors(old=>{if(!(id in old))return old;const next={...old};delete next[id];return next})
  }
  const pasteButton = async () => {
    try {
      const clipboard = await navigator.clipboard.read()
      const files: File[] = []
      for (const item of clipboard) {
        const type = item.types.find(t=>['image/png','image/jpeg','image/webp'].includes(t))
        if (type) { const blob=await item.getType(type);files.push(new File([blob],'粘贴图片.'+type.split('/')[1],{type})) }
      }
      if (!files.length) setError('剪贴板没有图片，可直接按 Command/Ctrl + V')
      else append(files, true)
    } catch { setError('无法读取剪贴板，请按 Command/Ctrl + V 粘贴图片') }
  }
  const submit = async () => {
    if (!items.length) { setError('请选择图片');return }
    const normalizedLibrary = normalizeAssetFields({ library }).library
    // 素材库是整批共用的字段，出错时只提示在素材库输入框下方，不逐行标红
    const libraryIssue = validateAssetFields({ library: normalizedLibrary, barcode: '', name: '素材' }).find(i => i.field === 'library')
    if (libraryIssue) { setItemErrors({}); setError(libraryIssue.message); return }
    const prepared = items.map((item, index) => ({ item, index, fields: normalizeAssetFields({ library: normalizedLibrary, barcode: item.barcode, name: item.name }) }))
    const errors: Record<string, string> = {}
    const invalid = prepared.filter(p => {
      const issue = validateAssetFields(p.fields)[0]
      if (!issue) return false
      errors[p.item.id] = issue.message
      return true
    })
    const first = invalid[0]
    if (first) {
      setItemErrors(errors)
      setError(invalid.length===1?`第 ${first.index+1} 张有误，请按标红提示修改`:`共 ${invalid.length} 张有误，已定位到第 ${first.index+1} 张，请按标红提示修改`)
      rows.current.get(first.item.id)?.scrollIntoView({ block: 'nearest' })
      return
    }
    setItemErrors({})
    setBusy(true);setError('')
    const done: Asset[] = []
    try {
      for (const { item, fields } of prepared) {
        const data = (await dataUrl(item.file)).split(',')[1]
        const asset = await studioApi.importAsset(fields, data, item.file.type)
        done.push(asset);remove(item)
      }
    } catch (e) { setError(errText(e)) }
    finally {
      if (done.length) {
        try { await onImported(done) } catch (e) { setError(errText(e)) }
      }
      setBusy(false)
    }
    if (done.length === items.length) clear()
  }
  if (!open) return null
  const hasItems = items.length > 0
  return <div className="overlay"><section className={'dialog importDialog'+(hasItems?' hasItems':'')} role="dialog" aria-modal="true" aria-label="导入素材">
    <div className="between"><h2>导入素材</h2><button disabled={busy} onClick={clear} title="关闭"><X size={17}/></button></div>
    <p>{hasItems ? `已读取 ${items.length} 张图片，确认条码（选填）、名称和素材库后保存。可继续拖入或粘贴图片追加。` : '选择图片、粘贴或拖入文件。素材将保存到主机素材库，之后可手动添加到画布。'}</p>
    {!hasItems&&<>
      <div className="importActions">
        <button onClick={()=>input.current?.click()} disabled={busy}><FolderOpen size={16}/>选择图片</button>
        <button onClick={()=>void pasteButton()} disabled={busy}><Clipboard size={16}/>粘贴图片</button>
        <button onClick={()=>folder.current?.click()} disabled={busy}><FolderPlus size={16}/>选择文件夹</button>
      </div>
      <p className="dropHint"><Upload size={14}/> 也可将图片拖入窗口，或按 Command / Ctrl + V 粘贴。</p>
    </>}
    <input ref={el=>{folder.current=el;if(el)el.setAttribute('webkitdirectory','')}} type="file" multiple hidden onChange={e=>{append(Array.from(e.target.files||[]));e.target.value=''}}/>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e=>{append(Array.from(e.target.files||[]));e.target.value=''}}/>
    <label>{ASSET_FIELDS.library.label}<ComboBox value={library} onChange={setLibrary} options={libraries} placeholder="选择或输入品牌素材库" ariaLabel={ASSET_FIELDS.library.label} disabled={busy} autoFocus={!defaultLibrary}/></label>
    <div className="importItems">{items.map(item=><div className={'importItem'+(itemErrors[item.id]?' hasError':'')} key={item.id}
      ref={el=>{if(el)rows.current.set(item.id,el);else rows.current.delete(item.id)}}>
      <img src={item.preview} alt="图片预览"/>
      <label>{ASSET_FIELDS.barcode.label}<input value={item.barcode} onChange={e=>change(item.id,{barcode:e.target.value})} placeholder={ASSET_FIELDS.barcode.placeholder} disabled={busy} aria-invalid={!!itemErrors[item.id]}/></label>
      <label>{ASSET_FIELDS.name.label}<input value={item.name} onChange={e=>change(item.id,{name:e.target.value})} placeholder={ASSET_FIELDS.name.placeholder} disabled={busy} aria-invalid={!!itemErrors[item.id]}/></label>
      <button title="移除" disabled={busy} onClick={()=>remove(item)}><X size={15}/></button>
      {itemErrors[item.id]&&<p className="importRowError">{itemErrors[item.id]}</p>}
    </div>)}</div>
    {error&&<p className="importError">{error}</p>}
    <button className="primary" disabled={busy||!items.length} onClick={()=>void submit()}>{busy?'正在导入…':'保存到素材库'}</button>
  </section></div>
}
