import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, cp, rm, rename, writeFile, readFile, access } from 'node:fs/promises'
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
  const [renameAssetStatus,renamedImport]=await call('/assets/'+imported.id,'PATCH',{barcode:'000124',name:'导入产品改名'})
  assert.equal(renameAssetStatus,200)
  assert.equal(renamedImport.name,'导入产品改名')
  assert.equal(renamedImport.barcode,'000124')
  assert((await call('/assets'))[1].some(a=>a.id===imported.id&&a.name==='导入产品改名'&&a.barcode==='000124'))
  assert.equal((await call('/assets/'+imported.id,'PATCH',{barcode:'bad_id',name:'无效'}))[0],400)
  await access(join(root,'assets','导入测试','000124_导入产品改名.webp'))
  const [moveAssetStatus,movedImport]=await call('/assets/'+imported.id,'PATCH',{library:'唯品素材库',barcode:'000124',name:'导入产品改名'})
  assert.equal(moveAssetStatus,200)
  assert.equal(movedImport.library,'唯品素材库')
  await access(join(root,'assets','唯品素材库','000124_导入产品改名.webp'))
  await assert.rejects(access(join(root,'assets','导入测试','000124_导入产品改名.webp')))
  const [noBarcodeStatus,noBarcode]=await call('/assets/import','POST',{...upload,barcode:'',name:'无条码产品'})
  assert.equal(noBarcodeStatus,200)
  assert.equal(noBarcode.barcode,'')
  await access(join(root,'assets','导入测试','_无条码产品.webp'))
  assert.equal((await call('/assets/scan','POST'))[0],200)
  assert((await call('/assets'))[1].some(a=>a.id===noBarcode.id&&a.barcode===''&&a.name==='无条码产品'))
  const [renamedNoBarcodeStatus,renamedNoBarcode]=await call('/assets/'+noBarcode.id,'PATCH',{barcode:'',name:'无条码产品改名'})
  assert.equal(renamedNoBarcodeStatus,200)
  assert.equal(renamedNoBarcode.barcode,'')
  await access(join(root,'assets','导入测试','_无条码产品改名.webp'))
  await assert.rejects(access(join(root,'assets','导入测试','_无条码产品.webp')))

  const template={mode:'text',format:'png',size:400,layers:[
    {id:'main',assetId:assets[0].id,role:'main',x:80,y:80,width:580,height:580,rotation:0},
    {id:'gift',assetId:assets[1].id,role:'gift',x:460,y:460,width:220,height:220,rotation:10},
    {id:'text',role:'text',x:70,y:680,width:600,height:70,rotation:0,text:'赠品组合',fontSize:38,color:'#222222'}
  ]}
  const payload={code:'TEST-001',barcode:'0001234567890',details:'测试商品',version:0,template}
  const saves=await Promise.all([call('/template','PUT',payload),call('/template','PUT',payload)])
  assert.deepEqual(saves.map(r=>r[0]).sort(),[200,409])
  const [versionStatus,versionSnapshot]=await call('/template/version?code=TEST-001&version=1')
  assert.equal(versionStatus,200)
  assert.equal(versionSnapshot.code,'TEST-001')
  assert.equal(versionSnapshot.version,1)
  assert.equal(versionSnapshot.template.layers.length,3)
  const [noopSaveStatus,noopSave]=await call('/template','PUT',{...payload,version:1})
  assert.equal(noopSaveStatus,200)
  assert.equal(noopSave.version,1)
  assert.equal((await call('/template/version?code=TEST-001&version=2'))[0],404)
  const exp={code:payload.code,version:1,requestId:randomUUID(),format:'png',size:400}
  assert.equal((await call('/exports','POST',{...exp,requestId:randomUUID(),version:0}))[0],400)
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
  assert.equal((await call('/assets/'+imported.id,'DELETE'))[0],200)
  const [,afterDelete]=await call('/assets')
  assert(afterDelete.some(a=>a.id===imported.id&&a.archived))
  assert(!afterDelete.some(a=>a.id===imported.id&&!a.archived))
  assert.equal((await fetch('http://127.0.0.1:'+port+'/api/files/'+imported.id,{headers:{'x-dewu-token':token}})).status,200)
  const [deletedExportStatus]=await call('/exports','POST',{code:'IMPORT-001',version:1,requestId:randomUUID(),format:'png',size:400})
  assert.equal(deletedExportStatus,200)
  const [renameProductStatus,renamedProduct]=await call('/products/rename','POST',{code:'IMPORT-001',newCode:'IMPORT-002'})
  assert.equal(renameProductStatus,200)
  assert.equal(renamedProduct.code,'IMPORT-002')
  assert.equal((await call('/products?code=IMPORT-001'))[1],null)
  assert.equal((await call('/products?code=IMPORT-002'))[1].version,1)
  assert.equal((await call('/exports?q=IMPORT-002'))[1].length,1)
  assert.equal((await call('/products/rename','POST',{code:'IMPORT-002',newCode:'TEST-001'}))[0],409)

  const [jpgStatus,jpgRecord]=await call('/exports','POST',{...exp,version:2,format:'jpg',size:800,requestId:randomUUID()})
  assert.equal(jpgStatus,200)
  const jpg=Buffer.from(await (await fetch('http://127.0.0.1:'+port+jpgRecord.url,{headers:{'x-dewu-token':token}})).arrayBuffer())
  assert.equal(jpg.readUInt16BE(0),0xffd8)
  const [saveJpgCustom]=await call('/template','PUT',{...payload,version:2,template:{...template,format:'jpg',jpgSize:1200}})
  assert.equal(saveJpgCustom,200)
  const expCustom={code:payload.code,version:3,requestId:randomUUID(),format:'jpg',size:1200}
  const [customJpgStatus,customJpgRecord]=await call('/exports','POST',expCustom)
  assert.equal(customJpgStatus,200)
  const customJpg=Buffer.from(await (await fetch('http://127.0.0.1:'+port+customJpgRecord.url,{headers:{'x-dewu-token':token}})).arrayBuffer())
  assert.equal(customJpg.readUInt16BE(0),0xffd8)
  let jpegSize=null
  for(let off=2;off<customJpg.length-9;){if(customJpg[off]!==0xff){off++;continue}const marker=customJpg[off+1];if(marker>=0xc0&&marker<=0xc3){jpegSize=[customJpg.readUInt16BE(off+7),customJpg.readUInt16BE(off+5)];break}if(marker===0xd8||marker===0xd9){off+=2;continue}off+=2+customJpg.readUInt16BE(off+2)}
  assert.deepEqual(jpegSize,[1200,1200])
  assert.equal((await call('/exports','POST',{...expCustom,size:800,requestId:randomUUID()}))[0],400)
  assert.equal((await call('/template','PUT',{...payload,version:3,template:{...template,format:'jpg',jpgSize:3000}}))[0],400)
  console.log('通过鉴权、并发冲突、PNG 导出、白底 JPG 自定义尺寸、幂等、搜索及素材改名测试')
} finally {
  child.kill()
  await new Promise(resolve=>child.once('exit',resolve))
  await rm(root,{recursive:true,force:true})
}
