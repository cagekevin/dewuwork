import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArrowDown, ArrowUp, CircleHelp, Copy, Download, FolderOpen, Grid2X2, List, LoaderCircle, RefreshCw, Save, Search, Settings, Trash2, Type, Undo2, Redo2, X, MousePointer2, Hand, Scan, Minus, Plus, SlidersHorizontal, ChevronDown, PanelLeftClose, PanelRightClose, FileImage, Box, Keyboard, CircleDot, } from 'lucide-react'
import { demoMode, setDemo, demoTemplate, saveDemoExport } from './demo'
import { Canvas, type StageHandle } from './Canvas'
import { api, host, setHost, token, request, imageUrl, useImageUrl } from './api'
import { emptyTemplate, useEditor } from './store'
import type { Asset, ExportRecord, Layer, Product, Template } from './types'
import './App.css'

const uid = () => crypto.randomUUID()
function Thumb({path}:{path:string}) { const url=useImageUrl(path);return <img src={url || undefined} alt=""/> }
type Draft = {code:string; barcode:string; details:string; version:number; template:Template}
function readDraft():Draft|null {try{return JSON.parse(localStorage.getItem('dewu.draft')||'null')}catch{return null}}
const modes = [{id:'main',label:'纯主产品'},{id:'gift',label:'主产品 + 赠品'},{id:'text',label:'产品 + 赠品 + 文字'}] as const
function App() {
  const {template,selected,select,update,patch,undo,redo,history,future}=useEditor()
  const [assets,setAssets]=useState<Asset[]>([]), [library,setLibrary]=useState('全部品牌'), [query,setQuery]=useState('')
  const [tab,setTab]=useState<'assets'|'exports'>('assets'), [list,setList]=useState(false), [connected,setConnected]=useState(false)
  const [code,setCode]=useState(''),[barcode,setBarcode]=useState(''),[details,setDetails]=useState(''),[version,setVersion]=useState(0)
  const [records,setRecords]=useState<ExportRecord[]>([]),[recordQuery,setRecordQuery]=useState('')
  const [dialog,setDialog]=useState<'settings'|'help'|'search'|null>(null),[address,setAddress]=useState(host()),[message,setMessage]=useState('')
  const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[zoom,setZoom]=useState(1)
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
  useEffect(()=>{const fn=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z' && !(e.target instanceof HTMLInputElement)){e.preventDefault();e.shiftKey?redo():undo();setDirty(true)}};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[undo,redo])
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
  const modify=(t:Template)=>{update(t);setDirty(true)}
  const add=async(a:Asset)=>{
    let ratio=1
    try {const im=new window.Image();im.src=await imageUrl(a.url);await im.decode();ratio=im.naturalWidth/im.naturalHeight} catch {notify('素材无法读取');return}
    const role:Layer['role']=template.layers.some(l=>l.role==='main')?'gift':'main'
    const l:Layer={id:uid(),assetId:a.id,role,x:role==='main'?110:445,y:role==='main'?110:390,width:(role==='main'?580:280)*Math.min(1,ratio),height:(role==='main'?580:280)/Math.max(1,ratio),rotation:0}
    modify({...template,mode:role==='gift'&&template.mode==='main'?'gift':template.mode,layers:[...template.layers,l]});select(l.id)
  }
  const addText=()=>{const l:Layer={id:uid(),role:'text',x:80,y:650,width:600,height:70,rotation:0,text:'输入文字',fontSize:42,color:'#222222'};modify({...template,mode:'text',layers:[...template.layers,l]});select(l.id)}
  const mode=(m:Template['mode'])=>{
    if(m==='text'){if(!template.layers.some(l=>l.role==='text')){addText();return}}
    const layers=template.layers.filter(l=>m==='main'?l.role==='main':m==='gift'?l.role!=='text':true)
    modify({...template,mode:m,layers});select(null)
  }
  const edit=(p:Partial<Layer>)=>{if(current){patch(current.id,p);setDirty(true)}}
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
      update(t);select(null);setDirty(true);setTab('assets');notify('已打开成品对应的 V'+r.version+'，保存将创建新版本')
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
  const thumbPath=(a:Asset)=>a.url.startsWith('/demo/')?a.url:a.url+'/thumb'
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
  return <div className="app">
    <header className="top">
      <div className="brand"><span className="brandMark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10 16 4l11 6-11 6Z" fill="currentColor"/><path d="m5 15 11 6 11-6v5l-11 6-11-6Z" fill="currentColor" opacity=".72"/></svg></span>
        <span className="brandName">得物工作台</span></div>
      <span className="topDivider"/><span className="workspaceName">图片编辑器</span>
      <div className="spacer"/>
      <button className={'connection '+(connected?'online':'')} onClick={()=>setDialog('settings')}><i/>{demo?'示例工作区':connected?'主机在线':'未连接主机'}</button>
      <span className="topDivider"/>
      <button className="topGhost" title="查找商品" onClick={()=>{setDialog('search');void findProducts(productQuery)}}><Search size={17}/></button>
      <button className="topGhost" title="使用帮助" onClick={()=>setDialog('help')}><CircleHelp size={17}/></button>
      <button className="saveBtn" disabled={busy||(!connected&&!demo)} onClick={()=>void doSave()}><Save size={15}/>保存</button>
      <button className="exportBtn" disabled={busy||(!connected&&!demo)} onClick={()=>demo?void exportDemo():void exportFile()}>{busy?<LoaderCircle size={15}/>:<Download size={15}/>}导出图片</button>
    </header>
    <div className={'workspace '+(!left?'noLeft ':'')+(!right?'noRight':'')}>
      <nav className="rail" aria-label="工作区导航">
        <div className="railTop">
          <button className={tab==='assets'&&left?'railActive':''} title="素材浏览器" aria-label="素材浏览器" onClick={()=>{setTab('assets');setLeft(true)}}><Grid2X2 size={19}/></button>
          <button className={tab==='exports'&&left?'railActive':''} title="成品库" aria-label="成品库" onClick={()=>{setLeft(true);void showExports()}}><Archive size={19}/></button>
          <button title="查找商品" aria-label="查找商品" onClick={()=>{setDialog('search');void findProducts(productQuery)}}><Search size={19}/></button>
        </div>
        <div className="railBottom"><button title="使用帮助" aria-label="使用帮助" onClick={()=>setDialog('help')}><CircleHelp size={19}/></button>
          <button title="设置" aria-label="设置" onClick={()=>setDialog('settings')}><Settings size={19}/></button></div>
      </nav>
      {left&&<aside className="left panel">
        <div className="panelHeading"><div><h2>{tab==='assets'?'素材浏览器':'成品库'}</h2></div>
          <button className="quietIcon" title="收起素材栏" onClick={()=>setLeft(false)}><PanelLeftClose size={16}/></button></div>
        <div className="libraryTabs"><button className={tab==='assets'?'active':''} onClick={()=>setTab('assets')}>原始素材</button><button className={tab==='exports'?'active':''} onClick={()=>void showExports()}>已导出</button></div>
        {tab==='assets'?<>
          <div className="libraryFilters">
            <div className="selectWrap"><Box size={15}/><select aria-label="品牌素材库" value={library} onChange={e=>setLibrary(e.target.value)}>{libraries.map(b=><option key={b}>{b}</option>)}</select><ChevronDown size={14}/></div>
            <label className="search"><Search size={15}/><input placeholder="搜索名称或条码" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button title="清除搜索" onClick={()=>setQuery('')}><X size={13}/></button>}</label>
          </div>
          <div className="subhead"><span>全部素材 <b>{filtered.length}</b></span><div className="viewSwitch"><button onClick={()=>setList(false)} className={!list?'active':''} title="网格视图"><Grid2X2 size={14}/></button><button onClick={()=>setList(true)} className={list?'active':''} title="列表视图"><List size={14}/></button></div></div>
          <div className={'assetGrid '+(list?'asList':'')}>{filtered.map(a=><button className="asset" key={a.id} onClick={()=>void add(a)} title={'添加 '+a.name}>
            <div className="thumb"><Thumb path={thumbPath(a)}/><span className="assetPlus"><Plus size={13}/></span></div><div className="assetInfo"><b>{a.name}</b><small>{a.barcode}</small></div></button>)}
            {!filtered.length&&<p className="empty">暂无素材。将图片放入主机的 assets/品牌名/，命名为 条码_素材名称。</p>}</div>
          <div className="libraryFooter"><span>素材库</span><button className="quietIcon" title="重新扫描素材" onClick={()=>void scan()}><RefreshCw size={14}/></button></div>
        </>:<><div className="libraryFilters"><label className="search"><Search size={15}/><input placeholder="商品编码 / 条码" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/></label>
          <button className="subtleBtn" onClick={()=>void showExports()}>搜索成品</button></div>
          <div className="records">{records.map(r=><button key={r.id} className="record" onClick={()=>void restoreVersion(r)}><Thumb path={r.url}/><span><b>{r.code}</b><small>{r.details} · V{r.version}</small></span></button>)}
          {!records.length&&<p className="empty">暂无匹配的成品</p>}</div></>}
      </aside>}
      <main className="stage">
        <div className="documentBar"><button className="docTab" title="编辑商品信息" onClick={()=>{setRight(true);setInfoOpen(true);setTimeout(()=>document.getElementById('product-info')?.scrollIntoView({block:'nearest'}),30)}}><FileImage size={15}/><span>{code||'未命名画布'}</span>{dirty&&<i className="dirtyDot"/>}</button>
          <span className="docKind">画布</span>
        </div>
        <div className="canvasToolbar">
          <div className="toolGroup"><button title="选择工具" className={tool==='select'?'toolActive':''} onClick={()=>setTool('select')}><MousePointer2 size={17}/></button>
            <button title="移动画布" className={tool==='hand'?'toolActive':''} onClick={()=>setTool('hand')}><Hand size={17}/></button>
            <button title="添加文字" onClick={addText}><Type size={17}/></button></div>
          <span className="toolDivider"/>
          <div className="toolGroup"><button title="撤销" disabled={!history.length} onClick={()=>{undo();setDirty(true)}}><Undo2 size={17}/></button>
            <button title="重做" disabled={!future.length} onClick={()=>{redo();setDirty(true)}}><Redo2 size={17}/></button></div>
          <span className="toolDivider"/>
          <div className="toolGroup"><button title="复制图层" disabled={!current} onClick={()=>{if(current){const l={...current,id:uid(),x:current.x+24,y:current.y+24};modify({...template,layers:[...template.layers,l]});select(l.id)}}}><Copy size={16}/></button>
            <button title="删除图层" disabled={!current} onClick={remove}><Trash2 size={16}/></button></div>
          <div className="toolbarEnd"><button title="重置画布缩放" onClick={()=>setZoom(1)}><Scan size={16}/></button>
            {!right&&<button title="展开属性栏" onClick={()=>setRight(true)}><SlidersHorizontal size={16}/></button>}</div>
        </div>
        <div className="canvasWorkspace">
          <Canvas assets={assets} handle={stage} zoom={zoom} tool={tool}/>
        </div>
        <div className="stageStatus"><span><span className="statusDot"/> {template.layers.length} 个图层</span>
          <div className="zoomControl"><button title="缩小" onClick={()=>setZoom(z=>Math.max(.5,z-.1))}><Minus size={14}/></button>
          <button className="zoomValue" title="适合窗口" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
          <button title="放大" onClick={()=>setZoom(z=>Math.min(2,z+.1))}><Plus size={14}/></button><span/><button title="适合窗口" onClick={()=>setZoom(1)}><Scan size={15}/></button></div>
        </div>
      </main>
      {right&&<aside className="right panel">
        <div className="inspectorHead"><div><h2>设计属性</h2></div><button className="quietIcon" title="收起属性栏" onClick={()=>setRight(false)}><PanelRightClose size={16}/></button></div>
        <section className="modeSection"><div className="sectionTitle"><h3>组合版式</h3></div>
          <div className="modeTiles">{modes.map((m,i)=><button key={m.id} className={template.mode===m.id?'chosen':''} onClick={()=>mode(m.id)} title={m.label}>
            <ModeGlyph variant={i}/><span>{['主产品','产品 + 赠品','含文字'][i]}</span></button>)}</div>
          {template.mode==='text'&&<button className="subtleBtn full" onClick={addText}><Type size={14}/>添加文字</button>}
        </section>
        <section className="layersSection"><div className="sectionTitle"><h3>图层</h3><span className="countPill">{template.layers.length}</span></div>
          <div className="layerList">{[...template.layers].reverse().map(l=>{
            const a=assets.find(a=>a.id===l.assetId)
            return <button key={l.id} className={l.id===selected?'chosen':''} onClick={()=>select(l.id)}>
              <span className="layerThumb">{l.role==='text'?<Type size={16}/>:a?<Thumb path={thumbPath(a)}/>:<FileImage size={15}/>}</span>
              <span className="layerName"><b>{l.role==='text'?l.text:a?.name||'素材缺失'}</b><small>{l.role==='main'?'主产品':l.role==='gift'?'赠品':'文字图层'}</small></span>
              <CircleDot size={13} className="layerDot"/></button>
          })}</div>
          {current&&<div className="layerActions"><button title="上移" onClick={()=>reorder(1)}><ArrowUp size={14}/></button><button title="下移" onClick={()=>reorder(-1)}><ArrowDown size={14}/></button><button title="删除图层" onClick={remove}><Trash2 size={14}/></button></div>}
        </section>
        <section><div className="sectionTitle"><h3>变换</h3><SlidersHorizontal size={14}/></div>
          {current?<><div className="props">{(['x','y','width','height','rotation'] as const).map((k,i)=><label key={k}><span>{['X','Y','W','H','°'][i]}</span><input aria-label={['X','Y','宽度','高度','旋转'][i]} type="number" value={Math.round(current[k])} onChange={e=>edit({[k]:Number(e.target.value)})}/></label>)}</div>
          {current.role==='text'&&<div className="textProps"><label>文字<input value={current.text||''} onChange={e=>edit({text:e.target.value})}/></label><label>字号<input type="number" value={current.fontSize||40} onChange={e=>edit({fontSize:Math.max(8,Number(e.target.value))})}/></label><label>颜色<input type="color" value={current.color||'#222222'} onChange={e=>edit({color:e.target.value})}/></label></div>}</>:<p className="panelHint">选择图层以调整位置和尺寸</p>}
        </section>
        <section><div className="sectionTitle"><h3>输出设置</h3><span className="formatTag">{template.format.toUpperCase()}</span></div>
          <div className="segment"><button className={template.format==='jpg'?'active':''} onClick={()=>modify({...template,format:'jpg'})}>白底图</button><button className={template.format==='png'?'active':''} onClick={()=>modify({...template,format:'png'})}>透明 PNG</button></div>
          {template.format==='png'?<label className="sizeField">边长<input type="number" min={100} max={600} value={template.size} onChange={e=>modify({...template,size:Math.max(100,Math.min(600,Number(e.target.value)||100))})}/><span>px</span></label>:<p className="panelHint">800 × 800 px</p>}</section>
        <section id="product-info"><details open={infoOpen||!code} onToggle={e=>setInfoOpen(e.currentTarget.open)}><summary><h3>商品信息</h3><ChevronDown size={14}/></summary>
          <div className="productFields"><label>商品编码<div className="lineRow"><input value={code} onChange={e=>{setCode(e.target.value);setDirty(true)}} placeholder="输入商品编码"/><button title="加载模板" onClick={()=>void load()}><FolderOpen size={15}/></button></div></label>
          <label>条码<input value={barcode} onChange={e=>{setBarcode(e.target.value);setDirty(true)}} placeholder="输入条码"/></label>
          <label>产品明细<input value={details} onChange={e=>{setDetails(e.target.value);setDirty(true)}} placeholder="名称、规格等"/></label></div></details></section>
      </aside>}
    </div>
    <footer><span><Keyboard size={13}/> {demo?'本地示例':'局域网工作区'}</span><span className="footerStatus">{dirty?'未保存修改':version?'已保存 V'+version:'就绪'}</span><span>得物工作台</span></footer>
    {recovery&&<div className="overlay"><div className="dialog"><h2>恢复上次草稿</h2><p>发现未保存的本地草稿 {recovery.code || '未命名商品'}。</p>
      <button className="primary" onClick={()=>{setCode(recovery.code);setLoadedCode(recovery.code);setBarcode(recovery.barcode);setDetails(recovery.details);setVersion(recovery.version);update(recovery.template,false);setDirty(true);setRecovery(null)}}>恢复草稿</button>
      <button onClick={()=>{localStorage.removeItem('dewu.draft');setRecovery(null)}}>丢弃草稿</button></div></div>}
    {message&&<div className="toast">{message}</div>}
    {dialog&&<div className="overlay"><div className="dialog"><div className="between"><h2>{dialog==='settings'?'连接设置':dialog==='search'?'查找商品':'使用帮助'}</h2><button onClick={()=>setDialog(null)}><X size={16}/></button></div>
      {dialog==='settings'?<><label>主机地址<input value={address} onChange={e=>setAddress(e.target.value)} placeholder="http://192.168.1.10:8787"/></label><label>访问凭据<input type="password" value={credential} onChange={e=>setCredential(e.target.value)}/></label><button className="primary" onClick={connect}>连接主机</button></>:dialog==='search'?<><label>商品编码、条码或产品明细<input value={productQuery} onChange={e=>setProductQuery(e.target.value)}/></label>
      <button className="primary" onClick={()=>void findProducts(productQuery)}>搜索</button>
      <div className="layerList">{matches.map(p=><button key={p.code} onClick={()=>{setDialog(null);void load(p.code)}}>{p.code} · {p.details} · {p.barcode}</button>)}</div></>:<><p>点击素材添加主产品和赠品。拖动画布中的图片调整位置，使用边角缩放和旋转手柄调整。填写商品编码后保存模板，导出时自动保存成品。</p><button className="primary" onClick={()=>setDialog(null)}>知道了</button></>}
    </div></div>}
  </div>
}
export default App


function ModeGlyph({variant}:{variant:number}) {
  return <svg className="modeGlyph" viewBox="0 0 58 34" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="56" height="32" rx="4" stroke="currentColor" opacity=".35"/>
    {variant===0?<rect x="21" y="7" width="16" height="20" rx="2" fill="currentColor" opacity=".8"/>:
      <><rect x="9" y="7" width="23" height="20" rx="2" fill="currentColor" opacity=".8"/>
      <rect x="30" y="13" width="15" height={variant===2?10:14} rx="2" fill="currentColor" opacity=".48"/>
      {variant===2&&<path d="M10 29h37" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>}</>}
  </svg>
}
