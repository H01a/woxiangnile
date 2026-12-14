import {monitor,recover} from './offline.mjs'
import {nameOf,profiles,saveProfile} from './profiles.mjs'
import {chat} from './chat.mjs'
import {valid,publish,checkVisit,partner,simulateVisit,sendToPartner} from './alerts.mjs'
const send=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
export default {
 async scheduled(controller,env){await monitor(env)},
 async fetch(req,env,ctx){
  const url=new URL(req.url),p=url.pathname,q=url.searchParams
  if(!env.HOME_CONFIG)return send({error:'尚未配对'},503)
  const config=JSON.parse(env.HOME_CONFIG)
  const auth=req.headers.get('authorization')
  const who=['A','B'].find(k=>config[k] && auth===(p==='/owntracks'?'Basic '+btoa(k+':'+config[k]):'Bearer '+config[k]))
  if(!who)return send({error:'请检查配对码'},401)
  const sql=(query,...args)=>env.DB.prepare(query).bind(...args)
  if(p==='/chat'&&req.method==='GET')return chat(req,sql,who,config,ctx,env.DB)
  if(p==='/avatar'&&req.method==='GET'){
   const id=q.get('id')
   if(!['A','B'].includes(id))return send({},400)
   const row=await sql('SELECT image,rev FROM avatars WHERE person=?',id).first()
   return send(row||{image:null})
  }
  if(p==='/latest'&&req.method==='GET'){
   const [A,B]=await Promise.all(['A','B'].map(id=>sql('SELECT t,lat,lon,acc FROM points WHERE person=? ORDER BY t DESC LIMIT 1',id).first()))
   return send({who,key:config.vapid.publicKey,A,B,profiles:await profiles(sql),alerts:true})
  }
  if(p==='/day'&&req.method==='GET'){
   const from=Date.parse(q.get('date')+'T00:00:00+08:00')/1000
   const person=q.get('person'),after=Number(q.get('after')||0)
   if(!Number.isFinite(from)||!['A','B'].includes(person)||!Number.isInteger(after))return send({},400)
   const {results}=await sql('SELECT t,lat,lon,acc FROM points WHERE person=? AND t>=? AND t<? ORDER BY t LIMIT 2000',person,Math.max(from,after+1),from+86400).all()
   return send({who,key:config.vapid.publicKey,alerts:true,profiles:await profiles(sql),points:results,more:results.length===2000})
  }
  if(p==='/alerts'&&req.method==='GET'){
   const visit=await sql('SELECT nickname,lookup,places,state FROM visits WHERE person=?',who).first()
   const receive=await sql('SELECT person FROM visit_receivers WHERE person=?',who).first()
   const offline=await sql('SELECT person FROM offline_receivers WHERE person=?',who).first()
   const state=JSON.parse(visit?.state||'{}')
   return send({offline:!!offline,sharing:!!visit,receiving:!!receive,nickname:visit?.nickname,lookup:!!visit?.lookup,placeCount:JSON.parse(visit?.places||'[]').length,stopped:!!state.arrived})
  }
  if(req.method!=='POST')return send({},405)
  const raw=await req.text()
  if(raw.length>(p==='/profile'?100000:16384))return send({},413)
  let b
  try{b=JSON.parse(raw)}catch{return send({},400)}
  if(!b||typeof b!=='object')return send({},400)
  if(p==='/profile'){
   const error=await saveProfile(sql,env.DB,who,b)
   return error?send({error},400):send({profiles:await profiles(sql)})
  }
  if(p==='/chat')return chat(req,sql,who,config,ctx,env.DB,b)
  if(p==='/owntracks'){
   if(b._type!=='location')return send([])
   const {tst,lat,lon,acc=null}=b
   if(!Number.isInteger(tst)||tst<1||tst>Date.now()/1000+300||!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180||!(acc===null||Number.isFinite(acc)&&acc>=0))return send({},400)
   const saved=await sql('INSERT OR IGNORE INTO points VALUES(?,?,?,?,?)',who,tst,lat,lon,acc).run()
   if(saved.meta.changes)ctx.waitUntil(Promise.all([
    recover(sql,who,tst),checkVisit(sql,who,{t:tst,lat,lon,acc},config,url.origin)
   ]))
   return send([])
  }
  if(p==='/alerts'){
   if(b.action==='offlineOn'&&valid(b.sub)){
    await env.DB.batch([
     sql("DELETE FROM offline_receivers WHERE person<>? AND json_extract(subscription,'$.endpoint')=?",who,b.sub.endpoint),
     sql('INSERT INTO offline_receivers(person,subscription) VALUES(?,?) ON CONFLICT(person) DO UPDATE SET subscription=excluded.subscription',who,JSON.stringify(b.sub))
    ])
    return send({ok:true})
   }
   if(b.action==='offlineOff'){
    await sql('DELETE FROM offline_receivers WHERE person=?',who).run()
    return send({ok:true})
   }
   if(b.action==='simulate'&&['arrival','departure'].includes(b.phase)){
    // The caller can only send a simulated notification to their own subscription.
    const source=partner(who)
    const status=await sendToPartner(sql,source,simulateVisit(source,b.phase),config,url.origin)
    if(!status)return send({error:'请先订阅对方提醒'},400)
    return send({source,recipient:who,phase:b.phase,status},status>=200&&status<300?200:502)
   }
   if(b.action==='shareVisits'){
    const nickname=await nameOf(sql,who)
    const places=b.places||[]
    if(!Array.isArray(places)||places.length>100||places.some(x=>!x||!Number.isFinite(x.lat)||!Number.isFinite(x.lon)||Math.abs(x.lat)>90||Math.abs(x.lon)>180||typeof x.name!=='string'||x.name.length>24))return send({error:'地点格式有误或超过 100 个'},400)
    await sql("INSERT INTO visits VALUES(?,?,?,?,?, '{}') ON CONFLICT(person) DO UPDATE SET nickname=excluded.nickname,lookup=excluded.lookup,places=excluded.places",who,nickname,b.lookup===true?1:0,JSON.stringify(places),Math.floor(Date.now()/1000)-1).run()
   }else if(b.action==='stopVisits')await sql('DELETE FROM visits WHERE person=?',who).run()
   else if(b.action==='subscribe'&&valid(b.sub)){
    const r=await publish(b.sub,'已开启停留与离开提醒',config.vapid,url.origin)
    if(!r.ok)return send({error:'推送服务返回 '+r.status},400)
    await env.DB.batch([
     sql("DELETE FROM visit_receivers WHERE person<>? AND json_extract(subscription,'$.endpoint')=?",who,b.sub.endpoint),
     sql('INSERT OR REPLACE INTO visit_receivers VALUES(?,?)',who,JSON.stringify(b.sub))
    ])
   }else if(b.action==='unsubscribe')await sql('DELETE FROM visit_receivers WHERE person=?',who).run()
   else return send({},400)
   return send({ok:true})
  }
  if(p==='/delete'&&b.confirm===who){
   const [r]=await env.DB.batch([sql('DELETE FROM points WHERE person=?',who),sql('DELETE FROM homes WHERE person=?',who),sql('DELETE FROM visits WHERE person=?',who),sql("DELETE FROM messages WHERE person=? AND kind IN ('arrival','departure')",who)])
   return send({removed:r.meta.changes})
  }
  if(p==='/test'){
   let stage='无法解析推送订阅'
   try{
    if(!valid(b))return send({error:'请使用 iPhone 主屏幕应用测试'},400)
    stage='连接推送服务失败，请稍后重试'
    const result=await publish(b,'情侣小家 · 通知测试成功',config.vapid,url.origin)
    return result.ok?send({ok:true}):send({error:'推送服务返回 '+result.status},400)
   }catch{return send({error:stage},400)}
  }
  return send({},404)
 }
}
