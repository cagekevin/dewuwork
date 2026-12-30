import { normalizeAssetFields, normalizeExportRecord, normalizeProjectFields, normalizeTemplate, validateAssetFields, validateProjectFields, validateTemplate } from './entities'
import type { Asset, ExportRecord, Product, Template } from './entities'
const names=['蓝色立方体','绿色三棱柱','黄色球体','紫色圆环','红色圆柱体','橙色星形','蓝色胶囊','粉色八面体','黄色半圆柱','绿色十字块']
export const demoAssets:Asset[]=names.map((name,i)=>({
  id:'demo-'+i, library:i<6?'碧斯素材库':'唯品素材库', barcode:'69012345678'+String(i).padStart(2,'0'),
  name,url:'/demo/'+i+'.webp',archived:false
}))
export const demoTemplate:Template={mode:'gift',format:'jpg',size:500,layers:[
  {id:'demo-back',assetId:'demo-1',role:'gift',x:385,y:110,width:305,height:285,rotation:0},
  {id:'demo-main',assetId:'demo-0',role:'main',x:95,y:255,width:405,height:390,rotation:0},
  {id:'demo-front',assetId:'demo-2',role:'gift',x:453,y:420,width:245,height:245,rotation:0}
]}
type DB={products:Product[]; exports:ExportRecord[]}
const read=():DB=>{try{return JSON.parse(localStorage.getItem('dewu.demo.db')||'{"products":[],"exports":[]}')}catch{return {products:[],exports:[]}}}
const write=(db:DB)=>localStorage.setItem('dewu.demo.db',JSON.stringify(db))
type AssetMeta=Record<string,Partial<Pick<Asset,'library'|'barcode'|'name'|'archived'>>>
const readMeta=():AssetMeta=>{try{return JSON.parse(localStorage.getItem('dewu.demo.assetMeta')||'{}')}catch{return {}}}
const writeMeta=(meta:AssetMeta)=>localStorage.setItem('dewu.demo.assetMeta',JSON.stringify(meta))
const readImported=():Asset[]=>{try{return JSON.parse(localStorage.getItem('dewu.demo.assets')||'[]')}catch{return []}}
const writeImported=(assets:Asset[])=>localStorage.setItem('dewu.demo.assets',JSON.stringify(assets))
const allAssets=():Asset[]=>{
  const meta=readMeta()
  return [...demoAssets,...readImported()].map(a=>meta[a.id]?{...a,...meta[a.id]}:a)
}
export let demoMode=false
export function setDemo(value:boolean){demoMode=value}
export async function demoApi(path:string,options?:RequestInit):Promise<unknown>{
  const url=new URL(path,'http://demo'),db=read()
  if(url.pathname==='/assets')return allAssets()
  if(url.pathname==='/assets/import'&&options?.method==='POST'){
    const p=JSON.parse(String(options.body)) as {library:string;barcode:string;name:string;data:string;mime?:string}
    const fields=normalizeAssetFields(p),issue=validateAssetFields(fields)[0]
    if(issue)throw new Error(issue.message)
    const imported=readImported()
    if(allAssets().some(a=>!a.archived&&a.library===fields.library&&a.barcode===fields.barcode&&a.name===fields.name))throw new Error('同名素材已存在')
    const bytes=Uint8Array.from(atob(p.data),c=>c.charCodeAt(0))
    const blob=new Blob([bytes],{type:p.mime||"image/png"})
    const url=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(blob)})
    const asset:Asset={id:crypto.randomUUID(),...fields,url,archived:false}
    try{localStorage.setItem('dewu.demo.assets',JSON.stringify([...imported,asset]))}catch{throw new Error('示例存储空间不足，请连接主机导入')}
    return asset
  }
  const assetMatch=url.pathname.match(/^\/assets\/([^/]+)$/)
  if(assetMatch){
    const id=assetMatch[1],existing=allAssets().find(a=>a.id===id)
    if(!existing)throw new Error('素材不存在')
    if(existing.archived)throw new Error('已归档或已删除的素材不能重命名')
    if(options?.method==='PATCH'){
      const p=JSON.parse(String(options.body)) as {library?:string;barcode:string;name:string}
      const fields=normalizeAssetFields({library:p.library||existing.library,barcode:p.barcode,name:p.name})
      const issue=validateAssetFields(fields)[0]
      if(issue)throw new Error(issue.message)
      if(allAssets().some(a=>!a.archived&&a.id!==id&&a.library===fields.library&&a.barcode===fields.barcode&&a.name===fields.name))throw new Error('同名素材已存在，请修改名称')
      if(demoAssets.some(a=>a.id===id)){
        const meta=readMeta();meta[id]={...meta[id],...fields};writeMeta(meta)
      }else{
        writeImported(readImported().map(a=>a.id===id?{...a,...fields}:a))
      }
      return {...existing,...fields}
    }
    if(options?.method==='DELETE'){
      if(demoAssets.some(a=>a.id===id)){
        const meta=readMeta();meta[id]={...meta[id],archived:true};writeMeta(meta)
      }else{
        writeImported(readImported().map(a=>a.id===id?{...a,archived:true}:a))
      }
      return {ok:true}
    }
  }
  if(url.pathname==='/assets/scan')return {count:allAssets().filter(a=>!a.archived).length}
  if(url.pathname==='/products/rename'&&options?.method==='POST'){
    const p=JSON.parse(String(options.body)) as {code:string;newCode:string}
    const next=normalizeProjectFields({code:p.newCode})
    const issue=validateProjectFields(next,{requireCode:true,emptyCodeMessage:'项目名称不能为空'})[0]
    if(issue)throw new Error(issue.message)
    const code=normalizeProjectFields({code:p.code}).code,newCode=next.code
    const old=db.products.find(v=>v.code===code)
    if(!old)return {code:newCode}
    if(newCode!==code&&db.products.some(v=>v.code===newCode))throw new Error('项目名称已存在，请换一个名称')
    db.products=db.products.map(v=>v.code===code?{...v,code:newCode}:v)
    db.exports=db.exports.map(r=>r.code===code?{...r,code:newCode}:r)
    write(db)
    return {code:newCode}
  }
  if(url.pathname==='/products'){
    const code=url.searchParams.get('code')
    if(code!==null){const target=normalizeProjectFields({code}).code;return db.products.find(p=>p.code===target)||null}
    const q=(url.searchParams.get('q')||'').toLowerCase()
    return db.products.filter(p=>[p.code,p.barcode,p.details].some(v=>v.toLowerCase().includes(q)))
  }
  if(url.pathname==='/template'&&options?.method==='PUT'){
    const p=JSON.parse(String(options.body)) as Product
    const fields=normalizeProjectFields(p)
    const issue=validateProjectFields(fields)[0]
    if(issue)throw new Error(issue.message)
    if(!p.template)throw new Error('模板结构无效')
    const template=normalizeTemplate(p.template)
    const templateIssue=validateTemplate(template)[0]
    if(templateIssue)throw new Error(templateIssue.message)
    const old=db.products.find(v=>v.code===fields.code)
    if((old?.version||0)!==p.version)throw new Error('示例模板版本冲突')
    if(old?.version===p.version&&old.template&&JSON.stringify(normalizeTemplate(old.template))===JSON.stringify(template)&&old.barcode===fields.barcode&&old.details===fields.details)return {version:old.version}
    const saved:Product={...p,...fields,template,version:p.version+1}
    db.products=[saved,...db.products.filter(v=>v.code!==fields.code)];write(db);return {version:saved.version}
  }
  if(url.pathname==='/exports'){
    const q=(url.searchParams.get('q')||'').toLowerCase()
    return db.exports.filter(r=>[r.code,r.barcode,r.details].some(v=>v.toLowerCase().includes(q)))
  }
  if(url.pathname==='/template/version'){
    const code=normalizeProjectFields({code:url.searchParams.get('code')||''}).code
    const product=db.products.find(p=>p.code===code)
    if(!product?.template)throw new Error('模板版本不存在')
    const version=Number(url.searchParams.get('version'))
    return {code:product.code,version:Number.isInteger(version)&&version>0?version:product.version,template:normalizeTemplate(product.template)}
  }
  throw new Error('演示功能不可用')
}

export function saveDemoExport(record:ExportRecord){const db=read();const normalized=normalizeExportRecord(record);db.exports=[normalized,...db.exports].slice(0,8);try{write(db)}catch{throw new Error("示例存储空间不足，请清理浏览器示例数据")}}