import { useEffect, useMemo, useRef, useState } from 'react'
import { demoMode, setDemo, demoTemplate, saveDemoExport } from './demo'
import type { StageHandle } from './Canvas'
import { api, host, setHost, token, request, imageUrl } from './api'
import { emptyTemplate, useEditor } from './store'
import type { Asset, ExportRecord, Layer, Product, Template } from './types'

const uid = () => crypto.randomUUID()
type Draft = {code:string; barcode:string; details:string; version:number; template:Template}
function readDraft():Draft|null {try{return JSON.parse(localStorage.getItem('dewu.draft')||'null')}catch{return null}}
export function useStudio() {
  const {template,selected,select,update,patch,undo,redo,history,future,dirty,setDirty}=useEditor()
  const [assets,setAssets]=useState<Asset[]>([]), [library,setLibrary]=useState('全部品牌'), [query,setQuery]=useState('')
  const [tab,setTab]=useState<'assets'|'exports'>('assets'), [list,setList]=useState(false), [connected,setConnected]=useState(false)
  const [code,setCode]=useState(''),[barcode,setBarcode]=useState(''),[details,setDetails]=useState(''),[version,setVersion]=useState(0)
  const [records,setRecords]=useState<ExportRecord[]>([]),[recordQuery,setRecordQuery]=useState('')
  const [dialog,setDialog]=useState<'settings'|'help'|'search'|'import'|null>(null),[address,setAddress]=useState(host()),[message,setMessage]=useState('')
  const [busy,setBusy]=useState(false),[zoom,setZoom]=useState(1)
  const [left,setLeft]=useState(true),[right,setRight]=useState(true)
  const [tool,setTool]=useState<'select'|'hand'>('select')
  const [infoOpen,setInfoOpen]=useState(false)
  const [demo,setDemoState]=useState(false)
  const initialized=useRef(false)
  const [credential,setCredential]=useState(token()),[recovery,setRecovery]=useState<Draft|null>(readDraft)
  const [loadedCode,setLoadedCode]=useState('')
  const [productQuery,setProductQuery]=useState(''),[matches,setMatches]=useState<Product[]>([])
  const stage=useRef<StageHandle>(null),timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify=(m:string)=>{setMessage(m);clearTimeout(timer.current);timer.current=setTimeout(()=>setMessage(''),3500)}
  const refresh=async()=>{
    try{const a=await api<Asset[]>('/assets');setAssets(a);setConnected(!demoMode)}
    catch{setConnected(false)
      if(!initialized.current && !localStorage.getItem('dewu.host')){
        setDemo(true);setDemoState(true);setAssets(await api<Asset[]>('/assets'))
        if(!readDraft()){update(demoTemplate,false);select('demo-front');setCode('DEMO-001');setLoadedCode('DEMO-001');setDetails('立体几何组合');setBarcode('6901234567800')}
      }
    } finally {initialized.current=true}
  }
  useEffect(()=>{
    if(!connected || demo)return
    let active=true
    request('/font').then(r=>{if(!r.ok)throw new Error('字体加载失败');return r.blob()}).then(async blob=>{
      const url=URL.createObjectURL(blob)
      try {const face=new FontFace('StudioSans','url('+url+')');await face.load();if(active)document.fonts.add(face)} finally {URL.revokeObjectURL(url)}
    }).catch(()=>{})
    return()=>{active=false}
  },[connected,demo])
  useEffect(()=>{if(dirty) localStorage.setItem('dewu.draft',JSON.stringify({code,barcode,details,version:code.trim()===loadedCode?version:0,template}))},[dirty,code,barcode,details,version,loadedCode,template])
  useEffect(()=>{void refresh();const t=setInterval(()=>void refresh(),30000);return()=>clearInterval(t)},[])
  useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(!dialog&&!recovery&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z' && !(e.target instanceof HTMLInputElement)){e.preventDefault();if(e.shiftKey)redo();else undo()}};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[undo,redo,dialog,recovery])
  useEffect(()=>{
    const fn=(e:KeyboardEvent)=>{
      if(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || dialog || recovery || e.metaKey || e.ctrlKey)return
      if(e.key.toLowerCase()==='v')setTool('select')
      if(e.key.toLowerCase()==='h')setTool('hand')
    }
    window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)
  },[dialog,recovery])
  const libraries=useMemo(()=>['全部品牌',...new Set(assets.filter(a=>!a.archived).map(a=>a.library))],[assets])
  const filtered=assets.filter(a=>!a.archived&&(library==='全部品牌'||a.library===library)&&[a.name,a.barcode].some(v=>v.toLowerCase().includes(query.toLowerCase())))
  const current=template.layers.find(l=>l.id===selected)
  const modify=(t:Template)=>{update(t)}
  const add=async(a:Asset)=>{
    let ratio=1
    try {const im=new window.Image();im.src=await imageUrl(a.url);await im.decode();ratio=im.naturalWidth/im.naturalHeight} catch {notify('素材无法读取');return}
    const role:Layer['role']=template.layers.some(l=>l.role==='main')?'gift':'main'
    const l:Layer={id:uid(),assetId:a.id,role,x:role==='main'?110:445,y:role==='main'?110:390,width:(role==='main'?580:280)*Math.min(1,ratio),height:(role==='main'?580:280)/Math.max(1,ratio),rotation:0}
    modify({...template,mode:role==='gift'&&template.mode==='main'?'gift':template.mode,layers:[...template.layers,l]});select(l.id)
  }
  const imported = async (_assets:Asset[]) => {
    await refresh()
    notify('素材已保存到素材库')
  }
  const addText=()=>{const l:Layer={id:uid(),role:'text',x:80,y:650,width:600,height:70,rotation:0,text:'输入文字',fontSize:42,color:'#222222'};modify({...template,mode:'text',layers:[...template.layers,l]});select(l.id)}
  const mode=(m:Template['mode'])=>{
    if(m==='text'){if(!template.layers.some(l=>l.role==='text')){addText();return}}
    const layers=template.layers.filter(l=>m==='main'?l.role==='main':m==='gift'?l.role!=='text':true)
    modify({...template,mode:m,layers});select(null)
  }
  const edit=(p:Partial<Layer>)=>{if(current){patch(current.id,p)}}
  const remove=()=>{if(current){modify({...template,layers:template.layers.filter(l=>l.id!==current.id)});select(null)}}
  const reorder=(d:number)=>{const ls=[...template.layers],i=ls.findIndex(l=>l.id===selected),j=i+d;if(i<0||j<0||j>=ls.length)return;[ls[i],ls[j]]=[ls[j],ls[i]];modify({...template,layers:ls})}
  const load=async(c=code)=>{
    if(!c.trim())return notify('请输入商品编码')
    if(dirty&&!window.confirm('当前有未保存修改，加载会替换画布。继续吗？'))return
    try {const p=await api<Product|null>('/products?code='+encodeURIComponent(c.trim()))
      if(!p){setCode(c.trim());setLoadedCode(c.trim());setVersion(0);setBarcode('');setDetails('');update(emptyTemplate(),false);select(null);setDirty(false);notify('新商品');return}
      setCode(p.code);setLoadedCode(p.code);setBarcode(p.barcode);setDetails(p.details);setVersion(p.version);update(p.template||emptyTemplate(),false);select(null);setDirty(false);setTab('assets');notify('已加载模板 V'+p.version)
    }catch(e){notify(String(e))}
  }
  const findProducts=async(q:string)=>{try{setMatches(await api<Product[]>('/products?q='+encodeURIComponent(q)))}catch(e){notify(String(e))}}
  const restoreVersion=async(r:ExportRecord)=>{
    if(dirty&&!window.confirm('当前有未保存修改，加载会替换画布。继续吗？'))return
    try{
      const [p,t]=await Promise.all([api<Product|null>('/products?code='+encodeURIComponent(r.code)),api<Template>('/template/version?code='+encodeURIComponent(r.code)+'&version='+r.version)])
      if(!p)throw new Error('商品不存在')
      setCode(p.code);setLoadedCode(p.code);setBarcode(p.barcode);setDetails(p.details);setVersion(p.version)
      update(t);select(null);setTab('assets');notify('已打开成品对应的 V'+r.version+'，保存将创建新版本')
    }catch(e){notify(String(e))}
  }
  const save=async()=>{
    if(!code.trim())throw new Error('请填写商品编码')
    if(!template.layers.some(l=>l.role==='main'))throw new Error('请先添加主产品')
    const r=await api<{version:number}>('/template',{method:'PUT',body:JSON.stringify({code:code.trim(),barcode:barcode.trim(),details:details.trim(),version:code.trim()===loadedCode?version:0,template})})
    setVersion(r.version);setLoadedCode(code.trim());setDirty(false);localStorage.removeItem('dewu.draft');return r.version
  }
  const doSave=async()=>{setBusy(true);try{const v=await save();notify('已保存 V'+v)}catch(e){notify(String(e))}finally{setBusy(false)}}
  const exportFile=async()=>{setBusy(true);try{
    const v=await save()

    const r=await api<{url:string}>('/exports',{method:'POST',body:JSON.stringify({code:code.trim(),version:v,requestId:uid(),format:template.format,size:template.format==='jpg'?800:template.size})})
    const a=document.createElement('a');a.download=code+'_'+details+'.'+template.format
    const blob=await (await request(r.url.replace(/^\/api/,''))).blob();const url=URL.createObjectURL(blob);a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);notify('已保存成品并下载')
  }catch(e){notify(String(e))}finally{setBusy(false)}}
  const scan=async()=>{try{await api('/assets/scan',{method:'POST'});await refresh();notify('素材已刷新')}catch(e){notify(String(e))}}
  const showExports=async(q=recordQuery)=>{setTab('exports');try{setRecords(await api<ExportRecord[]>('/exports?q='+encodeURIComponent(q)))}catch(e){notify(String(e))}}
  const thumbPath=(a:Asset)=>a.url.startsWith('/demo/')||a.url.startsWith('data:')?a.url:a.url+'/thumb'
  const exportDemo=async()=>{
    try{
      const v=await save();const data=stage.current?.exportImage();if(!data)throw new Error('画布未就绪')
      const a=document.createElement('a');a.href=data;a.download=(code||'DEMO')+'_'+(details||'示例')+'.'+template.format;a.click()
      saveDemoExport({id:uid(),code,barcode,details,version:v,format:template.format,size:template.format==='jpg'?800:template.size,url:data});void showExports();notify('示例成品已保存并下载')
    }catch(e){notify(String(e))}
  }
  const connect=()=>{
    try{setHost(address,credential);setDemo(false);setDemoState(false);setConnected(false);initialized.current=true
      if(demo){update(emptyTemplate(),false);select(null);setCode('');setLoadedCode('');setBarcode('');setDetails('');setVersion(0);setDirty(false);localStorage.removeItem('dewu.draft')}
      void refresh();setDialog(null)
    }catch(e){notify(String(e))}
  }
  useEffect(() => {
    const shortcuts=(e:KeyboardEvent)=>{
      if(dialog||recovery||busy)return
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(connected||demo)void doSave();return}
      if(e.target instanceof HTMLElement && (e.target.isContentEditable || !!e.target.closest('input,textarea,select')))return
      if((e.key==='Delete'||e.key==='Backspace')&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&current){e.preventDefault();remove()}
    }
    window.addEventListener('keydown',shortcuts)
    return()=>window.removeEventListener('keydown',shortcuts)
  })
  return {
    template, selected, select, undo, redo, history, future, assets, library, setLibrary,
    query, setQuery, tab, setTab, list, setList, connected, code, setCode, barcode,
    setBarcode, details, setDetails, version, setVersion, records, recordQuery, setRecordQuery,
    dialog, setDialog, address, setAddress, message, busy, dirty, zoom, setZoom,
    left, setLeft, right, setRight, tool, setTool, infoOpen, setInfoOpen, demo,
    credential, setCredential, recovery, setRecovery, setLoadedCode, productQuery,
    setProductQuery, matches, stage, libraries, filtered, current, modify, add,
    addText, mode, edit, remove, reorder, load, findProducts, restoreVersion, doSave,
    exportFile, scan, showExports, thumbPath, exportDemo, connect, setDirty, update, imported,
  }
}
