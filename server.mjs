import worker from './worker.mjs'
import http from 'node:http'
import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import * as push from 'web-push'
process.umask(0o077)
const dir=process.env.HOME_DATA || 'private'
fs.mkdirSync(dir,{recursive:true})
const file=dir+'/config.json', token=()=>randomBytes(18).toString('base64url')
if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify({A:token(),B:token(),vapid:push.generateVAPIDKeys()},null,2))
const config=JSON.parse(fs.readFileSync(file))
const db=new DatabaseSync(dir+'/home.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS points(person TEXT,t INTEGER,lat REAL,lon REAL,acc REAL,PRIMARY KEY(person,t)) WITHOUT ROWID')
for(const file of ['alerts.sql','visits.sql','chat.sql','profiles.sql','offline.sql'])db.exec(fs.readFileSync(file,'utf8'))
const DB={batch:stmts=>stmts.map(stmt=>stmt.run()),prepare:query=>({bind:(...args)=>{
 const stmt=db.prepare(query)
 return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}
}})}
const assets={'/profile.js':'profile.js','/room.js':'room.js','/':'index.html','/sw.js':'sw.js','/app.js':'app.js','/style.css':'style.css','/icon.png':'icon.png','/app.webmanifest':'app.webmanifest'}
for(const file of ['lulu-180.png','lulu-192.png','lulu-512.png','door.webp','tabs.webp'])assets['/'+file]=file
const types={webp:'image/webp',html:'text/html',js:'application/javascript',css:'text/css',png:'image/png',webmanifest:'application/manifest+json'}
const server=http.createServer(async(req,res)=>{
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
 try{
 const {pathname:p,searchParams:q}=new URL(req.url,'http://localhost')
 res.setHeader('Referrer-Policy','no-referrer')
 if(Object.hasOwn(assets,p)||['/leaflet.js','/leaflet.css'].includes(p)){
 const path=assets[p]?'public/'+assets[p]:'node_modules/leaflet/dist'+p
 const data=fs.readFileSync(path)
 res.writeHead(200,{'Content-Type':types[path.split('.').pop()],'Cache-Control':'no-cache'});return res.end(data)
 }
 if(['/avatar','/profile','/chat','/alerts','/owntracks','/delete','/latest','/day'].includes(p)){
  const request=new Request('http://localhost'+req.url,{method:req.method,headers:req.headers,
   body:req.method==='POST'?req:undefined,duplex:'half'})
  const result=await worker.fetch(request,{DB,HOME_CONFIG:JSON.stringify(config)},{waitUntil:promise=>promise.catch(()=>console.warn('background task failed'))})
  return send(await result.json(),result.status)
 }
 const auth=req.headers.authorization
 const who=['A','B'].find(k=>auth===(p==='/owntracks'?'Basic '+Buffer.from(k+':'+config[k]).toString('base64'):'Bearer '+config[k]))
 if(!who)return send({error:'请检查配对码'},401)
 if(req.method!=='POST')return send({},405)
 let raw=''
 for await(const chunk of req){raw+=chunk;if(raw.length>16384)return send({},413)}
 const b=JSON.parse(raw)
 if(p==='/test'){
 const u=new URL(b.endpoint)
 if(u.protocol!=='https:'||u.port||u.username||u.password||!['web.push.apple.com','fcm.googleapis.com'].includes(u.hostname))return send({error:'请使用 iPhone 主屏幕应用测试'},400)
 await push.sendNotification(b,'情侣小家 · 通知测试成功',{TTL:90,vapidDetails:{subject:process.env.VAPID_SUBJECT||'mailto:admin@example.org',...config.vapid}})
 return send({ok:true})
 }
 send({},404)
 }catch(e){send({error:e.statusCode?'推送服务返回 '+e.statusCode:'请求失败，请检查配置'},400)}
})
server.listen(Number(process.env.PORT||3817),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port))
