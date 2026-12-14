import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {advance,locate,notice} from './alerts.mjs'
import worker from './worker.mjs'
import {generateVAPIDKeys} from 'web-push'
import {randomBytes} from 'node:crypto'
test('Opt in and out, accuracy, boundary, stale and duplicate events',async t=>{
 const db=new DatabaseSync(':memory:')
 db.exec(fs.readFileSync('schema.sql','utf8')+fs.readFileSync('alerts.sql','utf8')+fs.readFileSync('visits.sql','utf8')+fs.readFileSync('chat.sql','utf8')+fs.readFileSync('profiles.sql','utf8')+fs.readFileSync('offline.sql','utf8'))
 const DB={batch:stmts=>stmts.map(stmt=>stmt.run()),prepare:query=>({bind:(...args)=>{
  const stmt=db.prepare(query)
  return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}
 }})}
 const env={DB,HOME_CONFIG:JSON.stringify({A:'aaa',B:'bbb',vapid:generateVAPIDKeys()})}
 const original=globalThis.fetch
 let pushes=0
 const endpoints=[]
 globalThis.fetch=async req=>{assert.equal(req.redirect,'manual');endpoints.push(new URL(req.url).pathname);pushes++;return new Response(null,{status:201})}
 t.after(()=>{globalThis.fetch=original;db.close()})
 async function call(path,body,auth='Bearer aaa'){
  let work
  const res=await worker.fetch(new Request('https://home.example.org'+path,{method:body?'POST':'GET',headers:{Authorization:auth},body:JSON.stringify(body)}),env,{waitUntil:p=>{work=p}})
  await work
  return res
 }
 const start=Math.floor(Date.now()/1000)
 let clock=start
 t.mock.method(Date,'now',()=>clock*1000)
 const send=(i,offset,acc=6)=>{clock=Math.max(clock,start+i);return call('/owntracks',{_type:'location',tst:start+i,lat:30+offset,lon:120,acc},'Basic '+btoa('A:aaa'))}
 const sub={endpoint:'https://web.push.apple.com/test',keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}}
 assert.equal((await call('/alerts',{action:'setHome'})).status,400)
 const place={name:'市图书馆',lat:30,lon:120}
 assert.equal((await call('/alerts',{action:'shareVisits',nickname:'小情',places:[place]})).status,200)
 assert.equal((await call('/alerts',{action:'subscribe',sub},'Bearer bbb')).status,200)
 const self={...sub,endpoint:'https://web.push.apple.com/self'}
 assert.equal((await call('/alerts',{action:'subscribe',sub:self})).status,200)
 pushes=1;endpoints.length=0
 const snapshot=()=>JSON.parse(db.prepare('SELECT state FROM visits').get().state)
 await send(0,.01)
 await send(60,.01)
 for(let i=120;i<420;i+=8)await send(i,0)
 assert.equal(pushes,1)
 await send(424,0);await send(424,0)
 assert.equal(pushes,2)
 assert.equal(snapshot().label,'市图书馆')
 assert.match(JSON.parse(notice('A','小情','arrival',snapshot(),snapshot().label)).body,/小情到达了市图书馆/)
 await send(432,.004,100);await send(440,.004);await send(448,0);await send(456,.003)
 assert.equal(pushes,2)
 await send(464,.003);await send(464,.003)
 assert.equal(pushes,3)
 await send(4,0)
 for(let i=472;i<=776;i+=8)await send(i,.003)
 assert.equal(pushes,4)
 assert.equal(snapshot().label,'30.0030°, 120.0000°')
 await call('/alerts',{action:'stopVisits'})
 await send(784,0);await send(792,0)
 assert.equal(pushes,4)
 await call('/alerts',{action:'unsubscribe'},'Bearer bbb')
 assert.deepEqual(db.prepare('SELECT kind FROM messages ORDER BY id').all().map(row=>row.kind),['arrival','departure','arrival'])
 assert.deepEqual(endpoints,['/test','/test','/test'])
 for(const phase of ['arrival','departure']){
  const res=await call('/alerts',{action:'simulate',phase})
  assert.deepEqual(await res.json(),{source:'B',recipient:'A',phase,status:201})
 }
 assert.deepEqual(endpoints.slice(3),['/self','/self'])
 await call('/alerts',{action:'unsubscribe'})
 assert.equal(db.prepare('SELECT count(*) n FROM visit_receivers').get().n,0)
})
test('Gaps reset candidates and reverse lookup is opt-in',async t=>{
 const p={t:100,lat:30,lon:120,acc:8}
 const r=advance(advance({},p).state,{...p,t:501})
 assert.equal(r.state.t,501)
 let calls=0
 t.mock.method(globalThis,'fetch',async()=>{
  calls++
  return Response.json({features:[{properties:{name:'人民公园',type:'house'},geometry:{coordinates:[120,30]}}]})
 })
 const opts={places:'[]',lookup:0}
 assert.equal(await locate(p,opts),'30.0000°, 120.0000°')
 assert.equal(calls,0)
 assert.equal(await locate(p,{...opts,lookup:1}),'人民公园附近')
 assert.equal(calls,1)
})
test('Text respects foreground acknowledgements, miss always pushes, retries do not duplicate',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 for(const file of ['visits.sql','chat.sql','profiles.sql','offline.sql'])db.exec(fs.readFileSync(file,'utf8'))
 const DB={batch:stmts=>stmts.map(stmt=>stmt.run()),prepare:query=>({bind:(...args)=>{
  const stmt=db.prepare(query)
  return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}
 }})}
 const env={DB,HOME_CONFIG:JSON.stringify({A:'aaa',B:'bbb',vapid:generateVAPIDKeys()})}
 const calls=[],tasks=[]
 t.mock.method(globalThis,'fetch',async req=>{calls.push(new URL(req.url).pathname);return new Response(null,{status:201})})
 async function call(who,b,path='/chat'){
  const r=await worker.fetch(new Request('https://home.example.org'+path,{method:b?'POST':'GET',headers:{Authorization:'Bearer '+who},body:JSON.stringify(b)}),env,{waitUntil:p=>tasks.push(p)})
  return r.json()
 }
 for(const id of ['aaa','bbb']){
  const sub={endpoint:'https://web.push.apple.com/'+id,keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}}
  await call(id,{action:'subscribe',sub})
 }
 const send=(kind,nonce)=>call('aaa',{kind,body:'测试消息',nonce})
 const first=await send('text','test-message-01')
 await call('bbb',{action:'seen',id:first.id})
 const miss=await send('miss','test-message-02')
 await call('bbb',{action:'seen',id:miss.id})
 await send('miss','test-message-02')
 await send('text','test-message-03')
 assert.deepEqual(await Promise.all(tasks),['seen',201,201])
 assert.deepEqual(calls,['/bbb','/bbb'])
 assert.equal((await call('bbb')).rows.length,3)
 assert.equal((await call('bbb',undefined,'/chat?after='+first.id)).rows.length,2)
 assert.equal((await call('bbb',undefined,'/chat?before='+miss.id)).rows.length,1)
 const action={kind:'breakup',nonce:'test-breakup-1234',body:'ignored',person:'A'}
 const reply=await call('aaa',action)
 assert.deepEqual(await call('aaa',action),reply)
 await call('bbb',action)
 const replies=(await call('aaa',undefined,'/chat?after='+miss.id)).rows.slice(1)
 assert.deepEqual(replies.map(r=>[r.person,r.kind,r.body]),[['B','text','你妈了个'],['A','text','你妈了个']])
 assert.equal(tasks.length,3)
 assert.deepEqual(calls,['/bbb','/bbb'])
})
test('Offline alerts only reach the affected phone, once until a fresh fix',async t=>{
 const {monitor,recover}=await import('./offline.mjs')
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 for(const file of ['schema.sql','offline.sql'])db.exec(fs.readFileSync(file,'utf8'))
 const DB={prepare:query=>({bind:(...args)=>{
  const stmt=db.prepare(query)
  return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}
 }})}
 const sql=(q,...args)=>DB.prepare(q).bind(...args)
 const env={DB,APP_ORIGIN:'https://home.example.org',HOME_CONFIG:JSON.stringify({vapid:generateVAPIDKeys()})}
 const calls=[]
 let status=201
 t.mock.method(globalThis,'fetch',async req=>{calls.push(new URL(req.url).pathname);return new Response(null,{status})})
 for(const id of ['A','B']){
  const sub={endpoint:'https://web.push.apple.com/'+id,keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}}
  sql('INSERT INTO offline_receivers(person,subscription) VALUES(?,?)',id,JSON.stringify(sub)).run()
 }
 await monitor(env,10000)
 assert.deepEqual(calls,[])
 const fix=async(id,t,now)=>{
  sql('INSERT INTO points VALUES(?,?,0,0,1)',id,t).run()
  await recover(sql,id,t,now)
 }
 await fix('A',10000,10000)
 await monitor(env,10300)
 assert.deepEqual(calls,[])
 await Promise.all([monitor(env,10301),monitor(env,10301)])
 await fix('A',10005,10310)
 await monitor(env,10400)
 assert.deepEqual(calls,['/A'])
 await fix('A',10401,10401)
 await monitor(env,10410)
 await fix('B',10600,10600)
 await monitor(env,10702)
 assert.deepEqual(calls,['/A','/A'])
 status=410
 await monitor(env,10901)
 assert.deepEqual(calls,['/A','/A','/B'])
 assert.equal(sql('SELECT person FROM offline_receivers WHERE person=?','B').first(),undefined)
})
