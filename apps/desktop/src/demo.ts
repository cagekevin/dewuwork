import type { Asset, ExportRecord, Product, Template } from './types'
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
export let demoMode=false
export function setDemo(value:boolean){demoMode=value}
export async function demoApi(path:string,options?:RequestInit):Promise<unknown>{
  const url=new URL(path,'http://demo'),db=read()
  if(url.pathname==='/assets')return [...demoAssets,...JSON.parse(localStorage.getItem('dewu.demo.assets')||'[]') as Asset[]]
  if(url.pathname==='/assets/import'&&options?.method==='POST'){
    const p=JSON.parse(String(options.body)) as {library:string;barcode:string;name:string;data:string;mime?:string}
    const imported=JSON.parse(localStorage.getItem('dewu.demo.assets')||'[]') as Asset[]
    if([...demoAssets,...imported].some(a=>a.library===p.library&&a.barcode===p.barcode&&a.name===p.name))throw new Error('同名素材已存在')
    const bytes=Uint8Array.from(atob(p.data),c=>c.charCodeAt(0))
    const blob=new Blob([bytes],{type:p.mime||"image/png"})
    const url=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(blob)})
    const asset:Asset={id:crypto.randomUUID(),library:p.library,barcode:p.barcode,name:p.name,url,archived:false}
    try{localStorage.setItem('dewu.demo.assets',JSON.stringify([...imported,asset]))}catch{throw new Error('示例存储空间不足，请连接主机导入')}
    return asset
  }
  if(url.pathname==='/assets/scan')return {count:demoAssets.length}
  if(url.pathname==='/products'){
    const code=url.searchParams.get('code')
    if(code!==null)return db.products.find(p=>p.code===code)||null
    const q=(url.searchParams.get('q')||'').toLowerCase()
    return db.products.filter(p=>[p.code,p.barcode,p.details].some(v=>v.toLowerCase().includes(q)))
  }
  if(url.pathname==='/template'&&options?.method==='PUT'){
    const p=JSON.parse(String(options.body)) as Product
    const old=db.products.find(v=>v.code===p.code)
    if((old?.version||0)!==p.version)throw new Error('示例模板版本冲突')
    p.version++;db.products=[p,...db.products.filter(v=>v.code!==p.code)];write(db);return {version:p.version}
  }
  if(url.pathname==='/exports'){
    const q=(url.searchParams.get('q')||'').toLowerCase()
    return db.exports.filter(r=>[r.code,r.barcode,r.details].some(v=>v.toLowerCase().includes(q)))
  }
  if(url.pathname==='/template/version'){
    return db.products.find(p=>p.code===url.searchParams.get('code'))?.template||null
  }
  throw new Error('演示功能不可用')
}

export function saveDemoExport(record:ExportRecord){const db=read();db.exports=[record,...db.exports].slice(0,8);try{write(db)}catch{throw new Error("示例存储空间不足，请清理浏览器示例数据")}}
