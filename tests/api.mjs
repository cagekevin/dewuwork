import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, cp, rm, rename, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const root=await mkdtemp(join(tmpdir(),'dewu-integration-'))
const token=randomUUID()+randomUUID()
const port=20000+Math.floor(Math.random()*20000)
const base='http://127.0.0.1:'+port+'/api'
await mkdir(join(root,'assets'))
await cp('examples/assets',join(root,'assets'),{recursive:true})
const child=spawn('target/debug/dewu-server',[],{env:{...process.env,DEWU_DATA:root,DEWU_LISTEN:'127.0.0.1:'+port,DEWU_TOKEN:token},stdio:['ignore','pipe','pipe']})
let logs=''
child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b)
const call=async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{'content-type':'application/json','x-dewu-token':token},...(body?{body:JSON.stringify(body)}:{})})
  return [r.status,await r.json()]
}
try {
  let ready=false
  for(let i=0;i<100;i++){try{if((await call('/health'))[0]===200){ready=true;break}}catch{};await new Promise(r=>setTimeout(r,100))}
  assert(ready,logs)
  assert.equal((await fetch(base+'/health')).status,401)
  const [,assets]=await call('/assets')
  assert.equal(assets.length,5)
  const uploadBytes=await readFile('examples/assets/碧斯素材库/6901234567890_蓝色立方体.webp')
  const upload={library:'导入测试',barcode:'000123',name:'导入产品',data:uploadBytes.toString('base64')}
  const [importStatus,imported]=await call('/assets/import','POST',upload)
  assert.equal(importStatus,200)
  assert.equal(imported.barcode,'000123')
  assert.equal((await call('/assets/import','POST',upload))[0],409)
  assert.equal((await call('/assets/import','POST',{...upload,library:'../escape'}))[0],400)
  assert.equal((await call('/assets/import','POST',{...upload,data:'bm90IGFuIGltYWdl'}))[0],400)
  assert((await call('/assets'))[1].some(a=>a.id===imported.id))

  const template={mode:'text',format:'png',size:400,layers:[
    {id:'main',assetId:assets[0].id,role:'main',x:80,y:80,width:580,height:580,rotation:0},
    {id:'gift',assetId:assets[1].id,role:'gift',x:460,y:460,width:220,height:220,rotation:10},
    {id:'text',role:'text',x:70,y:680,width:600,height:70,rotation:0,text:'赠品组合',fontSize:38,color:'#222222'}
  ]}
  const payload={code:'TEST-001',barcode:'0001234567890',details:'测试商品',version:0,template}
  const saves=await Promise.all([call('/template','PUT',payload),call('/template','PUT',payload)])
  assert.deepEqual(saves.map(r=>r[0]).sort(),[200,409])
  const exp={code:payload.code,version:1,requestId:randomUUID(),format:'png',size:400}
  const [status,record]=await call('/exports','POST',exp);assert.equal(status,200)
  assert.equal((await call('/exports','POST',exp))[1].id,record.id)
  assert.equal((await call('/exports','POST',{...exp,size:500}))[0],400)
  assert.equal((await call('/exports','POST',{...exp,format:'jpg',size:800}))[0],400)
  const concurrent={...exp,requestId:randomUUID()}
  const duplicates=await Promise.all([call('/exports','POST',concurrent),call('/exports','POST',concurrent)])
  assert.deepEqual(duplicates.map(r=>r[0]),[200,200])
  assert.equal(duplicates[0][1].id,duplicates[1][1].id)
  const image=Buffer.from(await (await fetch('http://127.0.0.1:'+port+record.url,{headers:{'x-dewu-token':token}})).arrayBuffer())
  assert.equal(image.readUInt32BE(16),400);assert.equal(image.readUInt32BE(20),400);assert.equal(image[25],6)
  const [searchStatus,records]=await call('/exports?q=0001234567890');assert.equal(searchStatus,200);assert.equal(records.length,2)
  const library='碧斯素材库'
  const old=join(root,'assets',library,'6901234567890_蓝色立方体.webp')
  await rename(old,join(root,'assets',library,'6901234567890_改名.webp'))
  await call('/assets/scan','POST')
  const [,renamed]=await call('/assets')
  assert(renamed.some(a=>a.name==='改名' && a.id===assets.find(a=>a.name==='蓝色立方体').id))
  // Replacing a source file must leave the previous asset available to old templates.
  await writeFile(join(root,'assets',library,'6901234567890_改名.webp'),
    await (await import('node:fs/promises')).readFile('examples/assets/碧斯素材库/6901234567892_黄色球体.webp'))
  await call('/assets/scan','POST')
  const [,replaced]=await call('/assets')
  const originalId=assets.find(a=>a.name==='蓝色立方体').id
  assert(replaced.some(a=>a.id===originalId && a.archived))
  assert(replaced.some(a=>a.name==='改名' && a.id!==originalId && !a.archived))
  const [oldExportStatus]=await call('/exports','POST',{...exp,requestId:randomUUID()})
  assert.equal(oldExportStatus,200)
  const [saveJpg]=await call('/template','PUT',{...payload,version:1,template:{...template,format:'jpg'}})
  assert.equal(saveJpg,200)
  const [importSave]=await call('/template','PUT',{...payload,code:'IMPORT-001',version:0,template:{...template,layers:[{...template.layers[0],assetId:imported.id}]}})
  assert.equal(importSave,200)

  const [jpgStatus,jpgRecord]=await call('/exports','POST',{...exp,version:2,format:'jpg',size:800,requestId:randomUUID()})
  assert.equal(jpgStatus,200)
  const jpg=Buffer.from(await (await fetch('http://127.0.0.1:'+port+jpgRecord.url,{headers:{'x-dewu-token':token}})).arrayBuffer())
  assert.equal(jpg.readUInt16BE(0),0xffd8)
  console.log('通过鉴权、并发冲突、PNG 导出、幂等、搜索及素材改名测试')
} finally {
  child.kill()
  await new Promise(resolve=>child.once('exit',resolve))
  await rm(root,{recursive:true,force:true})
}
