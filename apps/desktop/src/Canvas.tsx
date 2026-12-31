import { useEffect, useRef, useState } from 'react'
import { Stage, Layer as KLayer, Image as KImage, Text, Transformer, Rect } from 'react-konva'
import type Konva from 'konva'
import { useImageUrl } from './api'
import { useEditor } from './store'
import { templateOutputSize, TEMPLATE_SPEC } from './entities'
import type { Asset, Layer } from './entities'

export type StageHandle = { exportImage: () => string }
function Picture({ layer, asset, selected, onSelect }: { layer: Layer; asset?: Asset; selected: boolean; onSelect: () => void }) {
  const [img, setImg] = useState<HTMLImageElement>()
  const node = useRef<Konva.Image | null>(null)
  const tr = useRef<Konva.Transformer | null>(null)
  const patch = useEditor(s => s.patch)
  const url = useImageUrl(asset?.url)
  useEffect(() => {
    if (!url) return
    const im = new window.Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => setImg(im)
    im.src = url
    return () => { im.onload = null }
  }, [url])
  useEffect(() => {
    if (selected && node.current && tr.current) { tr.current.nodes([node.current]); tr.current.getLayer()?.batchDraw() }
  }, [selected, img])
  if (!img) return null
  return <>
    <KImage ref={node} image={img} shadowColor="#233248" shadowBlur={asset?.url.startsWith('/demo/')?15:0} shadowOpacity={asset?.url.startsWith('/demo/')?.16:0} shadowOffsetX={3} shadowOffsetY={8} x={layer.x} y={layer.y} width={layer.width} height={layer.height} rotation={layer.rotation}
      draggable onClick={onSelect} onTap={onSelect} onDragStart={onSelect}
      onDragEnd={e => patch(layer.id, { x: e.target.x(), y: e.target.y() })}
      onTransformEnd={() => { const n = node.current; if (!n) return; const sx=n.scaleX(), sy=n.scaleY(); n.scaleX(1); n.scaleY(1); patch(layer.id, { x:n.x(), y:n.y(), width:Math.max(10,n.width()*sx), height:Math.max(10,n.height()*sy), rotation:n.rotation() }) }} />
    {selected && <Transformer ref={tr} borderStroke="#739747" anchorStroke="#739747" anchorFill="#fff" anchorSize={8} anchorCornerRadius={2} keepRatio flipEnabled={false} boundBoxFunc={(old, next) => next.width < 10 || next.height < 10 ? old : next} />}
  </>
}
function TextLayer({ layer, selected, editing, onSelect, onStartEdit }: { layer: Layer; selected: boolean; editing: boolean; onSelect: () => void; onStartEdit: () => void }) {
  const node = useRef<Konva.Text | null>(null), tr = useRef<Konva.Transformer | null>(null)
  const patch = useEditor(s => s.patch)
  useEffect(() => { if (selected && !editing && node.current && tr.current) { tr.current.nodes([node.current]); tr.current.getLayer()?.batchDraw() } }, [selected, editing])
  return <><Text ref={node} visible={!editing} x={layer.x} y={layer.y} width={layer.width || 640} text={layer.text || ''} fontSize={layer.fontSize || 40} fill={layer.color || '#222222'} rotation={layer.rotation} fontFamily="StudioSans, Arial, sans-serif" align="center" wrap="char" draggable
    onClick={onSelect} onTap={onSelect} onDblClick={onStartEdit} onDblTap={onStartEdit} onDragEnd={e => patch(layer.id,{x:e.target.x(),y:e.target.y()})}
    onTransformEnd={() => {const n=node.current; if (!n) return; const fontSize=n.fontSize()*n.scaleX(); n.scaleX(1); n.scaleY(1); patch(layer.id,{x:n.x(),y:n.y(),rotation:n.rotation(),fontSize})}} />
    {selected && !editing && <Transformer ref={tr} borderStroke="#739747" anchorStroke="#739747" anchorFill="#fff" anchorSize={8} anchorCornerRadius={2} keepRatio flipEnabled={false} />}</>
}
function TextLayerEditor({ layer, scale, value, onChange, onCommit, onCancel }: {
  layer: Layer; scale: number; value: string
  onChange: (value: string) => void; onCommit: () => void; onCancel: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  const fontSize = (layer.fontSize || 40) * scale
  return <input ref={input} className="textLayerEditor" aria-label="编辑文字" value={value} maxLength={TEMPLATE_SPEC.textMaxChars} spellCheck={false}
    style={{
      left: layer.x * scale, top: layer.y * scale, width: (layer.width || 640) * scale,
      height: Math.max(18, fontSize * 1.2), fontSize, lineHeight: 1.2,
      color: layer.color || '#222222',
      transform: `rotate(${layer.rotation || 0}deg)`, transformOrigin: '0 0',
    }}
    onChange={e => onChange(e.target.value)}
    onBlur={onCommit}
    onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
      else if (e.key === 'Escape') { e.preventDefault(); onCancel() }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault(); e.stopPropagation(); onCommit()
        setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })))
      }
    }} />
}
export function Canvas({ assets, handle, zoom, tool }: { assets: Asset[]; handle: React.RefObject<StageHandle | null>; zoom: number; tool:'select'|'hand' }) {
  const { template, selected, select, patch } = useEditor()
  const container = useRef<HTMLDivElement>(null), stage = useRef<Konva.Stage>(null)
  const [fit, setFit] = useState(0.6)
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null)
  const activeEditing = editing && template.layers.some(l => l.id === editing.id && l.role === 'text') ? editing : null
  const editingLayer = activeEditing ? template.layers.find(l => l.id === activeEditing.id) : undefined
  if (editing && !activeEditing) setEditing(null)
  const finishEdit = (save: boolean) => {
    if (!editing) return
    const layer = template.layers.find(l => l.id === editing.id)
    if (save && layer && (layer.text || '') !== editing.draft) patch(editing.id, { text: editing.draft })
    setEditing(null)
  }
  const outputSize = templateOutputSize(template)
  const pan=useRef<{x:number;y:number;left:number;top:number}|null>(null)
  useEffect(() => {
    if (!container.current) return
    const ro = new ResizeObserver(([e]) => setFit(Math.max(.12, Math.min((e.contentRect.width-72)/800,(e.contentRect.height-68)/800,1.2))))
    ro.observe(container.current); return () => ro.disconnect()
  }, [])
  useEffect(() => {
    handle.current = { exportImage: () => {
      const s=stage.current
      if (!s) throw new Error('画布未就绪')
      const transformers=s.find('Transformer'); transformers.forEach(t => t.hide())
      const bg=s.findOne('#background') as Konva.Rect
      const was=bg.visible(); bg.visible(template.format==='jpg')
      const result=s.toDataURL({ pixelRatio: outputSize/(800*fit*zoom), mimeType:template.format==='jpg'?'image/jpeg':'image/png', quality:.98 })
      bg.visible(was); transformers.forEach(t => t.show()); s.batchDraw()
      return result
    }}
    return () => { handle.current=null }
  }, [handle, fit, zoom, template.format, outputSize])
  const scale=fit*zoom
  return <div className={'canvasArea '+(tool==='hand'?'handTool':'')} ref={container}
    onPointerDownCapture={e=>{if(tool==='hand'&&container.current){e.preventDefault();e.stopPropagation();pan.current={x:e.clientX,y:e.clientY,left:container.current.scrollLeft,top:container.current.scrollTop};e.currentTarget.setPointerCapture(e.pointerId)}}}
    onPointerMove={e=>{if(pan.current&&container.current){container.current.scrollLeft=pan.current.left+pan.current.x-e.clientX;container.current.scrollTop=pan.current.top+pan.current.y-e.clientY}}}
    onPointerUp={()=>{pan.current=null}} onPointerCancel={()=>{pan.current=null}}>
    <div className="paperWrap" style={{width:800*scale,height:800*scale}}>
    <div className="artboardLabel"><span><span className="artboardGlyph"/>画板 01</span><span>{outputSize} × {outputSize} px</span></div>
    <div className={'paper '+(template.format==='png'?'checkerboard':'')} style={{width:'100%',height:'100%'}}>
    <Stage ref={stage} width={800*scale} height={800*scale} scaleX={scale} scaleY={scale} onMouseDown={e => {if (e.target===e.target.getStage()) select(null)}}>
      <KLayer><Rect id="background" width={800} height={800} fill="white" visible={template.format==='jpg'} listening={false} />
      {template.layers.map(l => l.role==='text'
        ? <TextLayer key={l.id} layer={l} selected={selected===l.id} editing={activeEditing?.id===l.id} onSelect={() => select(l.id)}
            onStartEdit={() => { select(l.id); setEditing({ id: l.id, draft: l.text || '' }) }} />
        : <Picture key={l.id} layer={l} asset={assets.find(a=>a.id===l.assetId)} selected={selected===l.id} onSelect={() => select(l.id)} />)}
      </KLayer>
    </Stage>
  </div>
  {activeEditing && editingLayer && <TextLayerEditor key={activeEditing.id} layer={editingLayer} scale={scale} value={activeEditing.draft}
    onChange={v => setEditing(e => e ? { ...e, draft: v } : e)}
    onCommit={() => finishEdit(true)} onCancel={() => finishEdit(false)} />}
  </div></div>
}
