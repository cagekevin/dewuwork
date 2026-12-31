import { useEffect, useRef, useState } from 'react'
import { Archive, ArrowDown, ArrowUp, CircleHelp, Copy, Download, FolderOpen, Grid2X2, List, LoaderCircle, Pencil, RefreshCw, Save, Search, Settings, Trash2, Type, Undo2, Redo2, X, MousePointer2, Hand, Scan, Minus, Plus, SlidersHorizontal, ChevronDown, PanelLeftClose, PanelRightClose, FileImage, Box, Keyboard, CircleDot } from 'lucide-react'
import { Canvas } from './Canvas'
import { ComboBox, SelectMenu } from './Dropdown'
import { AssetImport } from './AssetImport'
import { useImageUrl } from './api'
import { hostShareAddress, hostShareText } from './host'
import { ASSET_FIELDS, FIELD_GUIDES, HOST_FIELDS, LAYER_FIELDS, LAYER_GEOMETRY_KEYS, PROJECT_FIELDS, REQUIRED_BADGE, TEMPLATE_SPEC, clearDraft, normalizeAssetFields, templateOutputSize, validateAssetFields } from './entities'
import type { Asset } from './entities'
import { useStudio } from './useStudio'
import './App.css'

function Thumb({path}:{path:string}) { const url=useImageUrl(path);return <img src={url || undefined} alt=""/> }
const modes = [{id:'main',label:'纯主产品'},{id:'gift',label:'主产品 + 赠品'},{id:'text',label:'产品 + 赠品 + 文字'}] as const
const errText = (e: unknown) => e instanceof Error ? e.message : String(e)
function App() {
  const {
    template, selected, select, undo, redo, history, future, assets, library, setLibrary,
    query, setQuery, tab, setTab, list, setList, connected, code, setCode, barcode,
    setBarcode, details, setDetails, version, setVersion, records, recordQuery, setRecordQuery,
    dialog, setDialog, address, setAddress, message, messageKind, dismissMessage, testing, connectionTest, setConnectionTest, testConnection, busy, dirty, zoom, setZoom, canSave,
    left, setLeft, right, setRight, tool, setTool, infoOpen, setInfoOpen, demo,
    credential, setCredential, recovery, setRecovery, setLoadedCode, productQuery,
    setProductQuery, matches, stage, libraries, filtered, current, modify, add,
    addText, mode, edit, remove, reorder, moveLayer, load, findProducts, restoreVersion, doSave,
    exportFile, scan, showExports, thumbPath, exportDemo, connect, setDirty, update, imported,
    renameAsset, deleteAsset, renameProject, notify, host, hostBusy, toggleHost, refreshHost,
    conflict, setConflict, loadLatestVersion,
  }=useStudio()
  const [assetMenu,setAssetMenu]=useState<{x:number;y:number;asset:Asset}|null>(null)
  const [renaming,setRenaming]=useState<Asset|null>(null)
  const [renameForm,setRenameForm]=useState({library:'',barcode:'',name:''})
  const [renameError,setRenameError]=useState(''),[renameBusy,setRenameBusy]=useState(false)
  const [projectEditing,setProjectEditing]=useState(false),[projectDraft,setProjectDraft]=useState('')
  const [layerDrag,setLayerDrag]=useState<{id:string;over:string;placement:'above'|'below'}|null>(null)
  const openSettings=()=>{setConnectionTest(null);setDialog('settings');void refreshHost()}
  const copyText=async(text:string)=>{
    try{await navigator.clipboard.writeText(text);notify('已复制')}
    catch{
      const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select()
      const ok=document.execCommand('copy');area.remove();notify(ok?'已复制':'复制失败，请手动复制',ok?'info':'error')
    }
  }
  const projectInput=useRef<HTMLInputElement>(null),cancelProject=useRef(false)
  useEffect(()=>{
    if(!assetMenu)return
    const close=()=>setAssetMenu(null)
    window.addEventListener('pointerdown',close);window.addEventListener('scroll',close,true);window.addEventListener('resize',close)
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
    window.addEventListener('keydown',escape)
    return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('scroll',close,true);window.removeEventListener('resize',close);window.removeEventListener('keydown',escape)}
  },[assetMenu])
  useEffect(()=>{if(projectEditing){projectInput.current?.focus();projectInput.current?.select()}},[projectEditing])
  const openRename=(a:Asset)=>{setAssetMenu(null);setRenameForm({library:a.library,barcode:a.barcode,name:a.name});setRenameError('');setRenaming(a)}
  const submitRename=async()=>{
    if(!renaming)return
    const fields=normalizeAssetFields(renameForm)
    const issue=validateAssetFields(fields)[0]
    if(issue){setRenameError(issue.message);return}
    setRenameBusy(true);setRenameError('')
    try{await renameAsset(renaming.id,fields);setRenaming(null)}catch(e){setRenameError(errText(e))}finally{setRenameBusy(false)}
  }
  const handleDeleteAsset=async(a:Asset)=>{
    setAssetMenu(null)
    if(!window.confirm(`删除素材“${a.name}”？已使用该素材的模板仍可正常打开。`))return
    try{await deleteAsset(a)}catch(e){notify(errText(e),'error')}
  }
  const commitProjectRename=async()=>{
    try{await renameProject(projectDraft);setProjectEditing(false)}
    catch(e){notify(errText(e),'error');setProjectEditing(false);setProjectDraft(code)}
  }
  return <div className="app">
    <header className="top">
      <div className="brand"><span className="brandMark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10 16 4l11 6-11 6Z" fill="currentColor"/><path d="m5 15 11 6 11-6v5l-11 6-11-6Z" fill="currentColor" opacity=".72"/></svg></span>
        <span className="brandName">得物工作台</span></div>
      <span className="topDivider"/><span className="workspaceName">图片编辑器</span>
      <div className="spacer"/>
      <button className={'connection '+(connected?'online':'')+(demo?' demo':'')} onClick={openSettings}><i/>{demo?'示例工作区（仅本机）':connected?'主机在线':'未连接主机'}</button>
      <span className="topDivider"/>
      <button className="topGhost" title="查找商品" onClick={()=>{setDialog('search');void findProducts(productQuery)}}><Search size={17}/></button>
      <button className="topGhost" title="使用帮助" onClick={()=>setDialog('help')}><CircleHelp size={17}/></button>
      <button className="saveBtn" disabled={busy||(!connected&&!demo)||!canSave} onClick={()=>void doSave()}><Save size={15}/>保存</button>
      <button className="exportBtn" disabled={busy||(!connected&&!demo)} onClick={()=>demo?void exportDemo():void exportFile()}>{busy?<LoaderCircle size={15}/>:<Download size={15}/>}导出图片</button>
    </header>
    {demo&&<div className="demoBanner" role="status"><span>示例工作区：保存和导出只保存在本机，不会同步到共享主机。</span><button onClick={openSettings}>连接主机</button></div>}
    <div className={'workspace '+(!left?'noLeft ':'')+(!right?'noRight':'')}>
      <nav className="rail" aria-label="工作区导航">
        <div className="railTop">
          <button className={tab==='assets'&&left?'railActive':''} title="素材浏览器" aria-label="素材浏览器" onClick={()=>{setTab('assets');setLeft(true)}}><Grid2X2 size={19}/></button>
          <button className={tab==='exports'&&left?'railActive':''} title="成品库" aria-label="成品库" onClick={()=>{setLeft(true);void showExports()}}><Archive size={19}/></button>
          <button title="查找商品" aria-label="查找商品" onClick={()=>{setDialog('search');void findProducts(productQuery)}}><Search size={19}/></button>
        </div>
        <div className="railBottom"><button title="使用帮助" aria-label="使用帮助" onClick={()=>setDialog('help')}><CircleHelp size={19}/></button>
          <button title="设置" aria-label="设置" onClick={openSettings}><Settings size={19}/></button></div>
      </nav>
      {left&&<aside className="left panel">
        <div className="panelHeading"><div><h2>{tab==='assets'?'素材浏览器':'成品库'}</h2></div>
          <button className="quietIcon" title="收起素材栏" onClick={()=>setLeft(false)}><PanelLeftClose size={16}/></button></div>
        <div className="libraryTabs"><button className={tab==='assets'?'active':''} onClick={()=>setTab('assets')}>原始素材</button><button className={tab==='exports'?'active':''} onClick={()=>void showExports()}>已导出</button></div>
        {tab==='assets'?<>
          <div className="libraryFilters">
            <button className="importTrigger" disabled={!connected&&!demo} onClick={()=>setDialog('import')}><Plus size={15}/>导入素材</button>
            <SelectMenu ariaLabel="品牌素材库" icon={<Box size={15}/>} value={library} options={libraries.map(b=>({value:b,label:b}))} onChange={setLibrary}/>
            <label className="search"><Search size={15}/><input placeholder="搜索名称或条码" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button title="清除搜索" onClick={()=>setQuery('')}><X size={13}/></button>}</label>
          </div>
          <div className="subhead"><span>全部素材 <b>{filtered.length}</b></span><div className="viewSwitch"><button onClick={()=>setList(false)} className={!list?'active':''} title="网格视图"><Grid2X2 size={14}/></button><button onClick={()=>setList(true)} className={list?'active':''} title="列表视图"><List size={14}/></button></div></div>
          <div className={'assetGrid '+(list?'asList':'')} id={FIELD_GUIDES.mainProduct.domId}>{filtered.map(a=><button className="asset" key={a.id} onClick={()=>void add(a)} onContextMenu={e=>{e.preventDefault();setAssetMenu({x:e.clientX,y:e.clientY,asset:a})}} title={'添加 '+a.name}>
            <div className="thumb"><Thumb path={thumbPath(a)}/><span className="assetPlus"><Plus size={13}/></span></div><div className="assetInfo"><b>{a.name}</b><small>{a.barcode||'无条码'}</small></div></button>)}
            {!filtered.length&&<p className="empty">暂无素材。将图片放入主机的 assets/品牌名/，命名为 条码_素材名称。</p>}</div>
          <div className="libraryFooter"><span>素材库</span><button className="quietIcon" title="重新扫描素材" onClick={()=>void scan()}><RefreshCw size={14}/></button></div>
        </>:<><div className="libraryFilters"><label className="search"><Search size={15}/><input placeholder="商品编码 / 条码" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/></label>
          <button className="subtleBtn" onClick={()=>void showExports()}>搜索成品</button></div>
          <div className="records">{records.map(r=><button key={r.id} className="record" onClick={()=>void restoreVersion(r)}><Thumb path={r.url}/><span><b>{r.code}</b><small>{r.details} · V{r.version}</small></span></button>)}
          {!records.length&&<p className="empty">暂无匹配的成品</p>}</div></>}
      </aside>}
      <main className="stage">
        <div className="documentBar"><button className="docTab" title="单击编辑商品信息，双击重命名项目" onClick={()=>{setRight(true);setInfoOpen(true);setTimeout(()=>document.getElementById('product-info')?.scrollIntoView({block:'nearest'}),30)}} onDoubleClick={e=>{e.preventDefault();e.stopPropagation();setProjectDraft(code);setProjectEditing(true)}}><FileImage size={15}/>{projectEditing?<input ref={projectInput} className="docNameInput" aria-label="项目名称" value={projectDraft} maxLength={100} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onChange={e=>setProjectDraft(e.target.value)} onBlur={()=>{if(cancelProject.current){cancelProject.current=false;setProjectDraft(code);setProjectEditing(false);return}void commitProjectRename()}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}else if(e.key==='Escape'){e.preventDefault();cancelProject.current=true;e.currentTarget.blur()}}}/>:<span>{code||'未命名画布'}</span>}{dirty&&<i className="dirtyDot"/>}</button>
          <span className="docKind">画布</span>
        </div>
        <div className="canvasToolbar">
          <div className="toolGroup"><button title="选择工具" className={tool==='select'?'toolActive':''} onClick={()=>setTool('select')}><MousePointer2 size={17}/></button>
            <button title="移动画布" className={tool==='hand'?'toolActive':''} onClick={()=>setTool('hand')}><Hand size={17}/></button>
            <button title="添加文字" onClick={addText}><Type size={17}/></button></div>
          <span className="toolDivider"/>
          <div className="toolGroup"><button title="撤销" disabled={!history.length} onClick={undo}><Undo2 size={17}/></button>
            <button title="重做" disabled={!future.length} onClick={redo}><Redo2 size={17}/></button></div>
          <span className="toolDivider"/>
          <div className="toolGroup"><button title="复制图层" disabled={!current} onClick={()=>{if(current){const l={...current,id:crypto.randomUUID(),x:current.x+24,y:current.y+24};modify({...template,layers:[...template.layers,l]});select(l.id)}}}><Copy size={16}/></button>
            <button title="删除图层（Delete / Backspace）" disabled={!current} onClick={remove}><Trash2 size={16}/></button></div>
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
            const drop=layerDrag&&layerDrag.id!==l.id&&layerDrag.over===l.id?layerDrag.placement:null
            return <div key={l.id} role="button" tabIndex={0} draggable title="拖动调整图层顺序，点击选中"
              className={'layerRow'+(l.id===selected?' chosen':'')+(layerDrag?.id===l.id?' dragging':'')+(drop?' drop-'+drop:'')}
              onClick={()=>select(l.id)}
              onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(l.id)}}}
              onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',l.id);select(l.id);setLayerDrag({id:l.id,over:l.id,placement:'above'})}}
              onDragOver={e=>{if(!layerDrag)return;e.preventDefault();e.dataTransfer.dropEffect='move';const box=e.currentTarget.getBoundingClientRect();const placement=e.clientY<box.top+box.height/2?'above':'below';if(layerDrag.over!==l.id||layerDrag.placement!==placement)setLayerDrag({...layerDrag,over:l.id,placement})}}
              onDrop={e=>{e.preventDefault();if(layerDrag&&layerDrag.id!==l.id)moveLayer(layerDrag.id,l.id,layerDrag.placement);setLayerDrag(null)}}
              onDragEnd={()=>setLayerDrag(null)}>
              <span className="layerThumb">{l.role==='text'?<Type size={16}/>:a?<Thumb path={thumbPath(a)}/>:<FileImage size={15}/>}</span>
              <span className="layerName"><b>{l.role==='text'?l.text:a?.name||'素材缺失'}</b><small>{l.role==='main'?'主产品':l.role==='gift'?'赠品':'文字图层'}</small></span>
              <CircleDot size={13} className="layerDot"/></div>
          })}</div>
          {current&&<div className="layerActions"><button title="上移" onClick={()=>reorder(1)}><ArrowUp size={14}/></button><button title="下移" onClick={()=>reorder(-1)}><ArrowDown size={14}/></button><button title="删除图层（Delete / Backspace）" onClick={remove}><Trash2 size={14}/></button></div>}
        </section>
        <section><div className="sectionTitle"><h3>变换</h3><SlidersHorizontal size={14}/></div>
          {current?<><div className="props">{LAYER_GEOMETRY_KEYS.map(k=><label key={k}><span>{LAYER_FIELDS[k].label}</span><input aria-label={LAYER_FIELDS[k].aria} type="number" value={Math.round(current[k])} onChange={e=>edit({[k]:Number(e.target.value)})}/></label>)}</div>
          {current.role==='text'&&<div className="textProps"><label>{LAYER_FIELDS.text.label}<input value={current.text||''} onChange={e=>edit({text:e.target.value})} placeholder={LAYER_FIELDS.text.placeholder}/></label><label>{LAYER_FIELDS.fontSize.label}<input type="number" min={LAYER_FIELDS.fontSize.min} max={LAYER_FIELDS.fontSize.max} value={current.fontSize||LAYER_FIELDS.fontSize.default} onChange={e=>edit({fontSize:Math.max(LAYER_FIELDS.fontSize.min,Number(e.target.value))})}/></label><label>{LAYER_FIELDS.color.label}<input type="color" value={current.color||LAYER_FIELDS.color.default} onChange={e=>edit({color:e.target.value})}/></label></div>}</>:<p className="panelHint">选择图层以调整位置和尺寸</p>}
        </section>
        <section><div className="sectionTitle"><h3>输出设置</h3><span className="formatTag">{template.format.toUpperCase()}</span></div>
          <div className="segment"><button className={template.format==='jpg'?'active':''} onClick={()=>modify({...template,format:'jpg'})}>白底图</button><button className={template.format==='png'?'active':''} onClick={()=>modify({...template,format:'png'})}>透明 PNG</button></div>
          <SizeField value={templateOutputSize(template)} min={template.format==='jpg'?TEMPLATE_SPEC.jpgSize.min:TEMPLATE_SPEC.size.min} max={template.format==='jpg'?TEMPLATE_SPEC.jpgSize.max:TEMPLATE_SPEC.size.max} onChange={v=>modify(template.format==='jpg'?{...template,jpgSize:v}:{...template,size:v})}/></section>
        <section id="product-info"><details open={infoOpen||!code} onToggle={e=>setInfoOpen(e.currentTarget.open)}><summary><h3>商品信息</h3><ChevronDown size={14}/></summary>
          <div className="productFields"><label><span className="fieldLabel">{FIELD_GUIDES.productCode.label}{FIELD_GUIDES.productCode.required&&<i className="requiredMark">{REQUIRED_BADGE}</i>}</span><div className="lineRow"><input id={FIELD_GUIDES.productCode.domId} value={code} onChange={e=>{setCode(e.target.value);setDirty(true)}} placeholder={FIELD_GUIDES.productCode.placeholder}/><button title="加载模板" onClick={()=>void load()}><FolderOpen size={15}/></button></div></label>
          <label>{PROJECT_FIELDS.barcode.label}<input value={barcode} onChange={e=>{setBarcode(e.target.value);setDirty(true)}} placeholder={PROJECT_FIELDS.barcode.placeholder}/></label>
          <label>{PROJECT_FIELDS.details.label}<input value={details} onChange={e=>{setDetails(e.target.value);setDirty(true)}} placeholder={PROJECT_FIELDS.details.placeholder}/></label></div></details></section>
      </aside>}
    </div>
    <footer><span><Keyboard size={13}/> {demo?'本地示例':'局域网工作区'}</span><span className="footerStatus">{dirty?'未保存修改':version?'已保存 V'+version:'就绪'}</span><span>得物工作台</span></footer>
    <AssetImport open={dialog==='import'} canOpen={!dialog&&!recovery&&(connected||demo)}
      onOpen={()=>setDialog('import')} onClose={()=>setDialog(null)} onImported={imported}
      defaultLibrary={library==='全部品牌'?'':library} libraries={libraries.filter(b=>b!=='全部品牌')}/>
    {recovery&&<div className="overlay"><div className="dialog"><h2>恢复上次草稿</h2><p>发现未保存的本地草稿 {recovery.code || '未命名商品'}。</p>
      <button className="primary" onClick={()=>{setCode(recovery.code);setLoadedCode(recovery.code);setBarcode(recovery.barcode);setDetails(recovery.details);setVersion(recovery.version);update(recovery.template,false);setDirty(true);setRecovery(null)}}>恢复草稿</button>
      <button onClick={()=>{clearDraft();setRecovery(null)}}>丢弃草稿</button></div></div>}
    {conflict&&<div className="overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label="版本冲突">
      <h2>版本冲突</h2>
      <p>「{conflict.code||'未命名商品'}」已被其他人保存了新版本，你刚才的修改没有保存到主机。</p>
      <p>当前修改仍在画布上，并已自动存为本机草稿，不会丢失。点「保留当前修改」可继续编辑自己的版本；点「加载最新版本」会换成同事保存的版本，之后可对照草稿重新修改再保存。</p>
      <div className="dialogActions"><button type="button" disabled={busy} onClick={()=>setConflict(null)}>保留当前修改</button><button type="button" className="primary" disabled={busy} onClick={()=>void loadLatestVersion()}>{busy?'正在加载…':'加载最新版本'}</button></div>
    </div></div>}
    {message&&<div className={'toast'+(messageKind==='error'?' error':'')} role={messageKind==='error'?'alert':'status'}><span>{message}</span><button title="关闭提示" onClick={dismissMessage}><X size={13}/></button></div>}
    {assetMenu&&<div className="contextMenu" style={{left:Math.max(8,Math.min(assetMenu.x,window.innerWidth-156)),top:Math.max(8,Math.min(assetMenu.y,window.innerHeight-92))}} onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()}>
      <button onClick={()=>openRename(assetMenu.asset)}><Pencil size={14}/>重命名</button>
      <button className="danger" onClick={()=>void handleDeleteAsset(assetMenu.asset)}><Trash2 size={14}/>删除</button>
    </div>}
    {renaming&&<div className="overlay"><form className="dialog" onSubmit={e=>{e.preventDefault();void submitRename()}}>
      <div className="between"><h2>重命名素材</h2><button type="button" disabled={renameBusy} onClick={()=>setRenaming(null)}><X size={16}/></button></div>
      <label>{ASSET_FIELDS.library.label}<ComboBox value={renameForm.library} onChange={v=>setRenameForm(f=>({...f,library:v}))} options={libraries.filter(b=>b!=='全部品牌')} placeholder="选择或输入品牌素材库" ariaLabel={ASSET_FIELDS.library.label} disabled={renameBusy} autoFocus/></label>
      <label>{ASSET_FIELDS.barcode.label}<input value={renameForm.barcode} onChange={e=>setRenameForm(f=>({...f,barcode:e.target.value}))} placeholder={ASSET_FIELDS.barcode.placeholder} disabled={renameBusy}/></label>
      <label>{ASSET_FIELDS.name.label}<input value={renameForm.name} onChange={e=>setRenameForm(f=>({...f,name:e.target.value}))} placeholder={ASSET_FIELDS.name.placeholder} disabled={renameBusy}/></label>
      {renameError&&<p className="importError">{renameError}</p>}
      <div className="dialogActions"><button type="button" disabled={renameBusy} onClick={()=>setRenaming(null)}>取消</button><button type="submit" className="primary" disabled={renameBusy}>{renameBusy?'正在保存…':'保存'}</button></div>
    </form></div>}
    {dialog&&dialog!=='import'&&<div className="overlay"><div className={'dialog'+(dialog==='settings'?' dialogWide':'')}><div className="between"><h2>{dialog==='settings'?'连接设置':dialog==='search'?'查找商品':'使用帮助'}</h2><button onClick={()=>setDialog(null)}><X size={16}/></button></div>
      {dialog==='settings'?<>
        {host?.supported&&<div className="hostMode">
          <div className="hostModeHead"><div><b>主机模式</b><small>{host.enabled?'本机是共享主机':'本机作为共享主机，为同事提供共享数据和素材'}</small></div>
            <button type="button" role="switch" aria-checked={host.enabled} aria-label="主机模式" className={'switch'+(host.enabled?' on':'')} disabled={hostBusy} onClick={()=>void toggleHost(!host.enabled)}><i/></button></div>
          {hostBusy&&<p className="hostPending">{host.enabled?'正在关闭主机服务…':'正在启动主机服务…'}</p>}
        </div>}
        {host?.supported&&host.enabled?<div className="hostShare">
          {host.running?<>
            <p className="hostShareTitle"><i/>已开启主机模式，同事可以连接这台电脑</p>
            <div className="shareRow"><span>主机地址</span><code>{hostShareAddress(host)}</code><button type="button" onClick={()=>void copyText(hostShareAddress(host))}><Copy size={13}/>复制</button></div>
            <div className="shareRow"><span>访问凭据</span><code>{host.token}</code><button type="button" onClick={()=>void copyText(host.token)}><Copy size={13}/>复制</button></div>
            <button type="button" className="copyShare" onClick={()=>void copyText(hostShareText(host))}><Copy size={13}/>复制连接信息（地址 + 凭据）</button>
            {!host.lanUrls.length&&<p className="importError">没取到本机局域网 IP，请在主机上运行 ipconfig 查看 IPv4，把地址里的 IP 换成它（端口 {host.port}）。</p>}
            <div className="hostSteps"><b>同事怎么连这台主机</b>
              <ol><li>打开得物工作台，点左下角齿轮（或顶部「未连接主机」）</li><li>「主机地址」「访问凭据」填入上面两项</li><li>点「测试连接」确认可用，再点「连接主机」</li></ol></div>
            <p className="hostHint">主机要保持开机并打开工作台。关闭窗口会最小化到托盘继续共享，托盘菜单点「退出」才停止。首次开启若弹出 Windows 防火墙提示，请点「允许访问」。</p>
            {host.error&&<p className="importError">{host.error}</p>}
          </>:<>
            <p className="importError">主机服务未运行{host.error?`：${host.error}`:''}</p>
            <p className="hostHint">可以把下面开关关掉再打开重试，日志见 {host.logPath}。</p>
          </>}
        </div>:<>
          <p className="dialogNote">向主机管理员索取主机地址和访问凭据，填写后先点「测试连接」，通过再点「连接主机」。</p>
          <label>{HOST_FIELDS.url.label}<input value={address} onChange={e=>setAddress(e.target.value)} placeholder={HOST_FIELDS.url.placeholder}/></label><label>{HOST_FIELDS.credential.label}<input type="password" value={credential} onChange={e=>setCredential(e.target.value)} placeholder={HOST_FIELDS.credential.placeholder}/></label>
          <div className="dialogActions"><button type="button" disabled={testing} onClick={()=>void testConnection()}>{testing?'正在测试…':'测试连接'}</button><button className="primary" onClick={connect}>连接主机</button></div>
          {connectionTest&&<p className={connectionTest.ok?'connectionTestOk':'importError'}>{connectionTest.message}</p>}
        </>}
      </>:dialog==='search'?<><label>商品编码、条码或产品明细<input value={productQuery} onChange={e=>setProductQuery(e.target.value)}/></label>
      <button className="primary" onClick={()=>void findProducts(productQuery)}>搜索</button>
      <div className="layerList">{matches.map(p=><button key={p.code} onClick={()=>{setDialog(null);void load(p.code)}}>{p.code} · {p.details} · {p.barcode}</button>)}</div></>:<><p>点击素材添加主产品和赠品。拖动画布中的图片调整位置，使用边角缩放和旋转手柄调整。填写商品编码后保存模板，导出时自动保存成品。</p><button className="primary" onClick={()=>setDialog(null)}>知道了</button></>}
    </div></div>}
  </div>
}
export default App


function SizeField({value,min,max,onChange}:{value:number;min:number;max:number;onChange:(v:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  useEffect(()=>{setDraft(String(value))},[value])
  const commit=(raw:string)=>{
    const n=Math.round(Number(raw))
    if(!raw.trim()||!Number.isFinite(n)){setDraft(String(value));return}
    const next=Math.max(min,Math.min(max,n))
    setDraft(String(next))
    if(next!==value)onChange(next)
  }
  return <label className="sizeField" title={`${min}–${max} px`}><span>边长</span><input aria-label="输出边长" type="number" min={min} max={max} value={draft}
    onChange={e=>{const raw=e.target.value;setDraft(raw);const n=Math.round(Number(raw));if(raw.trim()!==''&&Number.isFinite(n)&&n>=min&&n<=max&&n!==value)onChange(n)}}
    onBlur={e=>commit(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/><span>px</span></label>
}

function ModeGlyph({variant}:{variant:number}) {
  return <svg className="modeGlyph" viewBox="0 0 58 34" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="56" height="32" rx="4" stroke="currentColor" opacity=".35"/>
    {variant===0?<rect x="21" y="7" width="16" height="20" rx="2" fill="currentColor" opacity=".8"/>:
      <><rect x="9" y="7" width="23" height="20" rx="2" fill="currentColor" opacity=".8"/>
      <rect x="30" y="13" width="15" height={variant===2?10:14} rx="2" fill="currentColor" opacity=".48"/>
      {variant===2&&<path d="M10 29h37" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>}</>}
  </svg>
}
