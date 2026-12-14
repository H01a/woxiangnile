import {nameOf,profiles,saveProfile} from './profiles.mjs'
import {valid,publish,partner} from './alerts.mjs'

const respond=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const bad=error=>respond({error},400)
const cols='id,person,nickname,kind,body,created,visit'
export async function notifyChat(sql,row,config,origin,delay=5500){
 const dest=partner(row.person)
 if(row.kind==='text'){
  await new Promise(resolve=>setTimeout(resolve,delay))
  const seen=await sql('SELECT last_id FROM chat_seen WHERE person=?',dest).first()
  if(seen?.last_id>=row.id)return 'seen'
 }
 const target=await sql('SELECT subscription FROM chat_receivers WHERE person=?',dest).first()
 if(!target)return 'unsubscribed'
 const body=row.kind==='miss'?row.nickname+'想你了 ♥':row.nickname+'：'+row.body.slice(0,100)
 const r=await publish(JSON.parse(target.subscription),JSON.stringify({chat:true,body}),config.vapid,origin)
 if([404,410].includes(r.status))await sql('DELETE FROM chat_receivers WHERE person=? AND subscription=?',dest,target.subscription).run()
 return r.status
}
export async function chat(req,sql,who,config,ctx,db,body){
 const {origin,searchParams:q}=new URL(req.url)
 if(req.method==='GET'){
  const before=Number(q.get('before')),after=Number(q.get('after'))
  if(![before,after].every(n=>Number.isSafeInteger(n)&&n>=0))return bad('无效的消息编号')
  const result=after?await sql('SELECT '+cols+' FROM messages WHERE id>? ORDER BY id LIMIT 51',after).all():
   await sql('SELECT '+cols+' FROM messages WHERE id<? ORDER BY id DESC LIMIT 51',before||Number.MAX_SAFE_INTEGER).all()
  const rows=result.results.slice(0,50)
  if(!after)rows.reverse()
  const data={who,rows,more:result.results.length>50,profiles:await profiles(sql)}
  if(!q.has('after')&&!before){
   data.name=data.profiles[who].name
   data.other=data.profiles[partner(who)].name
   data.subscribed=!!await sql('SELECT person FROM chat_receivers WHERE person=?',who).first()
   data.key=config.vapid.publicKey
   data.alerts=true
  }
  return respond(data)
 }
 const b=body
 if(b.action==='seen'&&Number.isSafeInteger(b.id)&&b.id>0){
  await sql("INSERT INTO chat_seen SELECT ?,id FROM messages WHERE id=? AND person<>? AND kind='text' ON CONFLICT(person) DO UPDATE SET last_id=max(last_id,excluded.last_id)",who,b.id,who).run()
  return respond({ok:true})
 }
 if(b.action==='name'&&typeof b.name==='string'&&b.name.trim()&&b.name.length<=16){
  const error=await saveProfile(sql,db,who,{name:b.name})
  if(error)return bad(error)
  return respond({ok:true})
 }
 if(b.action==='subscribe'&&valid(b.sub)){
  await db.batch([sql("DELETE FROM chat_receivers WHERE person<>? AND json_extract(subscription,'$.endpoint')=?",who,b.sub.endpoint),
   sql('INSERT OR REPLACE INTO chat_receivers VALUES(?,?)',who,JSON.stringify(b.sub))])
  return respond({ok:true})
 }
 if(b.action==='unsubscribe'){
  await sql('DELETE FROM chat_receivers WHERE person=?',who).run()
  return respond({ok:true})
 }
 if(!['miss','text','breakup'].includes(b.kind)||typeof b.nonce!=='string'||!/^[a-zA-Z0-9-]{12,64}$/.test(b.nonce))return bad('消息格式错误')
 // A fixed two-player interaction. Neither the reply nor its author is client-supplied.
 const autoReply=b.kind==='breakup'
 const sender=autoReply?partner(who):who
 const kind=autoReply?'text':b.kind
 const nonce=autoReply?'breakup:'+who+':'+b.nonce:b.nonce
 const text=autoReply?'你妈了个':kind==='miss'?'想你了':typeof b.body==='string'?b.body.trim():''
 if(!text||text.length>1000)return bad('请输入 1 至 1000 个字符')
 const name=await nameOf(sql,sender)
 const saved=await sql('INSERT OR IGNORE INTO messages(person,nickname,kind,body,created,nonce) VALUES(?,?,?,?,?,?)',sender,name,kind,text,Math.floor(Date.now()/1000),nonce).run()
 const row=await sql('SELECT '+cols+' FROM messages WHERE person=? AND nonce=?',sender,nonce).first()
 if(!autoReply&&saved.meta.changes)ctx.waitUntil(notifyChat(sql,row,config,origin))
 return respond({id:row.id})
}
