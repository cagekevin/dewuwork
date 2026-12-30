import { useEffect, useMemo, useRef, useState } from 'react'
import { demoMode, setDemo, demoTemplate, saveDemoExport } from './demo'
import type { StageHandle } from './Canvas'
import { request, imageUrl } from './api'
import { useEditor } from './store'
import { FIELD_GUIDES, clearDraft, createEmptyTemplate, createTextLayer, hasHostConfig, loadDraft, loadHostConfig, normalizeAssetFields, normalizeProjectFields, normalizeTemplate, revealField, saveDraft, saveHostConfig, templateOutputSize, validateProjectFields, validateTemplate } from './entities'
import type { Asset, AssetFields, Draft, ExportRecord, FieldKey, Layer, Product, Template } from './entities'
import { studioApi } from './studioApi'

const uid = () => crypto.randomUUID()
const errText = (e: unknown) => e instanceof Error ? e.message : String(e)
export function useStudio() {
  const {template,selected,select,update,patch,undo,redo,history,future,dirty,setDirty}=useEditor()
  const [assets,setAssets]=useState<Asset[]>([]), [library,setLibrary]=useState('全部品牌'), [query,setQuery]=useState('')
  const [tab,setTab]=useState<'assets'|'exports'>('assets'), [list,setList]=useState(false), [connected,setConnected]=useState(false)
  const [code,setCode]=useState(''),[barcode,setBarcode]=useState(''),[details,setDetails]=useState(''),[version,setVersion]=useState(0)
  const [records,setRecords]=useState<ExportRecord[]>([]),[recordQuery,setRecordQuery]=useState('')
  const initialHost=loadHostConfig()
  const [dialog,setDialog]=useState<'settings'|'help'|'search'|'import'|null>(null),[address,setAddress]=useState(initialHost.url),[message,setMessage]=useState(''),[messageKind,setMessageKind]=useState<'info'|'error'>('info')
  const [busy,setBusy]=useState(false),[zoom,setZoom]=useState(1)
  const [left,setLeft]=useState(true),[right,setRight]=useState(true)
  const [tool,setTool]=useState<'select'|'hand'>('select')
  const [infoOpen,setInfoOpen]=useState(false)
  const [demo,setDemoState]=useState(false)
  const initialized=useRef(false)
  const [credential,setCredential]=useState(initialHost.credential),[recovery,setRecovery]=useState<Draft|null>(()=>loadDraft())
  const [loadedCode,setLoadedCode]=useState('')
  const [productQuery,setProductQuery]=useState(''),[matches,setMatches]=useState<Product[]>([])
  const stage=useRef<StageHandle>(null),timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify=(m:string, kind:'info'|'error'='info')=>{setMessage(m);setMessageKind(kind);clearTimeout(timer.current);timer.current=setTimeout(()=>setMessage(''),kind==='error'?10000:3500)}
  const dismissMessage=()=>{clearTimeout(timer.current);setMessage('')}
  const refresh=async(showError=false)=>{
    try{const a=await studioApi.listAssets();setAssets(a);setConnected(!demoMode)}
    catch(e){setConnected(false)
      if(showError)notify('无法连接主机：'+errText(e),'error')
      if(!initialized.current && !hasHostConfig()){
        setDemo(true);setDemoState(true);setAssets(await studioApi.listAssets())
        if(!loadDraft()){update(demoTemplate,false);select('demo-front');setCode('DEMO-001');setLoadedCode('DEMO-001');setDetails('立体几何组合');setBarcode('6901234567800')}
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
  useEffect(()=>{if(dirty) saveDraft({code,barcode,details,version:code.trim()===loadedCode?version:0,template})},[dirty,code,barcode,details,version,loadedCode,template])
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
    try {const im=new window.Image();im.src=await imageUrl(a.url);await im.decode();ratio=im.naturalWidth/im.naturalHeight} catch {notify('素材无法读取','error');return}
    const role:Layer['role']=template.layers.some(l=>l.role==='main')?'gift':'main'
    const l:Layer={id:uid(),assetId:a.id,role,x:role==='main'?110:445,y:role==='main'?110:390,width:(role==='main'?580:280)*Math.min(1,ratio),height:(role==='main'?580:280)/Math.max(1,ratio),rotation:0}
    modify({...template,mode:role==='gift'&&template.mode==='main'?'gift':template.mode,layers:[...template.layers,l]});select(l.id)
  }
  const imported = async (_assets:Asset[]) => {
    await refresh()
    setTab('assets')
    notify('素材已保存到素材库')
  }
  const renameAsset=async(id:string,input:AssetFields)=>{
    const fields=normalizeAssetFields(input)
    await studioApi.renameAsset(id,fields)
    await refresh()
    notify('素材已更新')
  }
  const deleteAsset=async(a:Asset)=>{
    await studioApi.deleteAsset(a.id)
    await refresh()
    notify('素材已删除')
  }
  const renameProject=async(next:string)=>{
    const fields=normalizeProjectFields({code:next}),old=normalizeProjectFields({code}).code,value=fields.code
    const issue=validateProjectFields(fields,{requireCode:true,emptyCodeMessage:'项目名称不能为空'})[0]
    if(issue)throw new Error(issue.field==='code'&&issue.message.includes('过长')?'项目名称过长（最多 100 字节）':issue.message)
    if(value===old)return
    if((connected||demo)&&loadedCode&&old===loadedCode&&version>0){
      await studioApi.renameProject(old,value)
      setCode(value);setLoadedCode(value);notify('项目已重命名')
      return
    }
    setCode(value);setLoadedCode(value);setDirty(true);notify('项目已重命名')
  }
  const addText=()=>{const l=createTextLayer(uid());modify({...template,mode:'text',layers:[...template.layers,l]});select(l.id)}
  const mode=(m:Template['mode'])=>{
    if(m==='text'){if(!template.layers.some(l=>l.role==='text')){addText();return}}
    const layers=template.layers.filter(l=>m==='main'?l.role==='main':m==='gift'?l.role!=='text':true)
    modify({...template,mode:m,layers});select(null)
  }
  const edit=(p:Partial<Layer>)=>{if(current){patch(current.id,p)}}
  const remove=()=>{if(current){modify({...template,layers:template.layers.filter(l=>l.id!==current.id)});select(null)}}
  const reorder=(d:number)=>{const ls=[...template.layers],i=ls.findIndex(l=>l.id===selected),j=i+d;if(i<0||j<0||j>=ls.length)return;[ls[i],ls[j]]=[ls[j],ls[i]];modify({...template,layers:ls})}
  const locateField=(key:FieldKey)=>{
    const guide=FIELD_GUIDES[key]
    if(guide.panel==='right-info'){setRight(true);setInfoOpen(true)}
    else if(guide.panel==='left-assets'){setLeft(true);setTab('assets')}
    revealField(key)
  }
  const fieldError=(key:FieldKey)=>{locateField(key);return new Error(FIELD_GUIDES[key].message)}
  const load=async(c=code)=>{
    const target=normalizeProjectFields({code:c}).code
    if(!target){locateField('productCode');return notify(FIELD_GUIDES.productCode.message,'error')}
    const codeIssue=validateProjectFields({code:target,barcode:'',details:''})[0]
    if(codeIssue){locateField('productCode');return notify(codeIssue.message,'error')}
    if(dirty&&!window.confirm('当前有未保存修改，加载会替换画布。继续吗？'))return
    try {const p=await studioApi.getProject(target)
      if(!p){setCode(target);setLoadedCode(target);setVersion(0);setBarcode('');setDetails('');update(createEmptyTemplate(),false);select(null);setDirty(false);notify('新商品');return}
      const fields=normalizeProjectFields(p)
      setCode(fields.code);setLoadedCode(fields.code);setBarcode(fields.barcode);setDetails(fields.details);setVersion(p.version);update(normalizeTemplate(p.template||createEmptyTemplate()),false);select(null);setDirty(false);setTab('assets');notify('已加载模板 V'+p.version)
    }catch(e){notify(errText(e),'error')}
  }
  const findProducts=async(q:string)=>{try{setMatches(await studioApi.findProjects(q))}catch(e){notify(errText(e),'error')}}
  const restoreVersion=async(r:ExportRecord)=>{
    if(dirty&&!window.confirm('当前有未保存修改，加载会替换画布。继续吗？'))return
    try{
      const [p,versionSnapshot]=await Promise.all([studioApi.getProject(r.code),studioApi.getVersion(r.code,r.version)])
      if(!p)throw new Error('商品不存在')
      const fields=normalizeProjectFields(p)
      setCode(fields.code);setLoadedCode(fields.code);setBarcode(fields.barcode);setDetails(fields.details);setVersion(p.version)
      update(normalizeTemplate(versionSnapshot.template));select(null);setTab('assets');notify('已打开成品对应的 V'+r.version+'，保存将创建新版本')
    }catch(e){notify(errText(e),'error')}
  }
  const isSavedState=()=>!dirty&&version>0&&normalizeProjectFields({code}).code===loadedCode
  const save=async()=>{
    const fields=normalizeProjectFields({code,barcode,details})
    if(!fields.code)throw fieldError('productCode')
    const issue=validateProjectFields(fields)[0]
    if(issue){if(issue.field==='code')locateField('productCode');throw new Error(issue.message)}
    if(!template.layers.some(l=>l.role==='main'))throw fieldError('mainProduct')
    const draftTemplate=normalizeTemplate(template)
    const templateIssue=validateTemplate(draftTemplate)[0]
    if(templateIssue)throw new Error(templateIssue.message)
    if((connected||demo)&&version>0&&!dirty&&fields.code===loadedCode){clearDraft();return version}
    const r=await studioApi.saveTemplate({...fields,version:fields.code===loadedCode?version:0,template:draftTemplate})
    setCode(fields.code);setVersion(r.version);setLoadedCode(fields.code);setDirty(false);clearDraft();return r.version
  }
  const doSave=async()=>{
    if((connected||demo)&&isSavedState()){notify('没有需要保存的修改');return}
    setBusy(true);try{const v=await save();notify('已保存 V'+v)}catch(e){notify(errText(e),'error')}finally{setBusy(false)}
  }
  const exportFile=async()=>{setBusy(true);try{
    const v=await save()
    const fields=normalizeProjectFields({code,barcode,details})
    const r=await studioApi.exportImage({code:fields.code,version:v,requestId:uid(),format:template.format,size:templateOutputSize(template)})
    const a=document.createElement('a');a.download=fields.code+'_'+fields.details+'.'+template.format
    const blob=await (await request(r.url.replace(/^\/api/,''))).blob();const url=URL.createObjectURL(blob);a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);notify('已保存成品并下载')
  }catch(e){notify(errText(e),'error')}finally{setBusy(false)}}
  const scan=async()=>{try{await studioApi.scanAssets();await refresh();notify('素材已刷新')}catch(e){notify(errText(e),'error')}}
  const showExports=async(q=recordQuery)=>{setTab('exports');try{setRecords(await studioApi.listExports(q))}catch(e){notify(errText(e),'error')}}
  const thumbPath=(a:Asset)=>a.url.startsWith('/demo/')||a.url.startsWith('data:')?a.url:a.url+'/thumb'
  const exportDemo=async()=>{
    try{
      const v=await save();const data=stage.current?.exportImage();if(!data)throw new Error('画布未就绪')
      const fields=normalizeProjectFields({code,barcode,details})
      const a=document.createElement('a');a.href=data;a.download=(fields.code||'DEMO')+'_'+(fields.details||'示例')+'.'+template.format;a.click()
      saveDemoExport({id:uid(),code:fields.code,barcode:fields.barcode,details:fields.details,version:v,format:template.format,size:templateOutputSize(template),url:data});void showExports();notify('示例成品已保存并下载')
    }catch(e){notify(errText(e),'error')}
  }
  const connect=()=>{
    try{const config=saveHostConfig({url:address,credential});setAddress(config.url);setCredential(config.credential);setDemo(false);setDemoState(false);setConnected(false);initialized.current=true
      if(demo){update(createEmptyTemplate(),false);select(null);setCode('');setLoadedCode('');setBarcode('');setDetails('');setVersion(0);setDirty(false);clearDraft()}
      void refresh(true);setDialog(null)
    }catch(e){notify(errText(e),'error')}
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
  const canSave=dirty||version===0||normalizeProjectFields({code}).code!==loadedCode
  return {
    template, selected, select, undo, redo, history, future, assets, library, setLibrary,
    query, setQuery, tab, setTab, list, setList, connected, code, setCode, barcode,
    setBarcode, details, setDetails, version, setVersion, records, recordQuery, setRecordQuery,
    dialog, setDialog, address, setAddress, message, messageKind, dismissMessage, busy, dirty, zoom, setZoom,
    left, setLeft, right, setRight, tool, setTool, infoOpen, setInfoOpen, demo,
    credential, setCredential, recovery, setRecovery, setLoadedCode, productQuery,
    setProductQuery, matches, stage, libraries, filtered, current, modify, add,
    addText, mode, edit, remove, reorder, load, findProducts, restoreVersion, doSave,
    exportFile, scan, showExports, thumbPath, exportDemo, connect, setDirty, update, imported,
    renameAsset, deleteAsset, renameProject, notify, canSave,
  }
}
