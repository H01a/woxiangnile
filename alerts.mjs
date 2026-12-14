import {generateRequestDetails} from 'web-push'
export function valid(sub){
 try{
  const u=new URL(sub.endpoint)
  return ['https://web.push.apple.com','https://fcm.googleapis.com'].includes(u.origin)&&!u.username&&!u.password&&sub.keys?.auth&&sub.keys?.p256dh
 }catch{return false}
}
export async function publish(sub,message,vapid,subject){
 if(!valid(sub))throw Error('invalid subscription')
 const {headers,body}=generateRequestDetails(sub,message,{TTL:90,vapidDetails:{subject,...vapid}})
 return fetch(new Request(sub.endpoint,{method:'POST',headers,body,redirect:'manual'}))
}
export function distance(a,b){
 const rad=Math.PI/180
 const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2
 return 12742000*Math.asin(Math.min(1,Math.sqrt(h)))
}
export function usable(p,now){
 return p&&p.acc!=null&&p.acc<=50&&p.t>=now-90&&p.t<=now+10
}

// A candidate must remain close to the initial sample. A confirmed visit
// survives brief GPS excursions and only ends after two reliable fixes.
export function advance(s,p){
 const start=()=>({lat:p.lat,lon:p.lon,t:p.t,last:p.t,count:1})
 if(!s.t)return {state:start()}
 const d=distance(s,p)
 if(!s.arrived){
  if(p.t-s.last>120||d>80)return {state:start()}
  const state={...s,last:p.t,count:s.count+1}
  if(p.t-s.t>=300&&state.count>=4)return {state:{...state,arrived:true},event:'arrival',visit:state}
  return {state}
 }
 if(d-p.acc<=140)return {state:{...s,out:null,last:p.t}}
 if(!s.out||p.t-s.out.t>60)return {state:{...s,out:p,last:p.t}}
 return {state:distance(s.out,p)<=80?{...start(),t:s.out.t,lat:s.out.lat,lon:s.out.lon,count:2}:start(),event:'departure',visit:s}
}
export async function locate(v,prefs){
 let label='',best=101
 for(const x of JSON.parse(prefs.places)){
  const d=distance(v,x)
  if(d<=100&&d<best){best=d;label=x.name}
 }
 if(label)return label
 const lat=v.lat.toFixed(4),lon=v.lon.toFixed(4)
 if(prefs.lookup){
  try{
   const r=await fetch('https://photon.komoot.io/reverse?lat='+lat+'&lon='+lon+'&radius=0.15&limit=5',{
    headers:{'Accept-Language':'zh-CN,zh','User-Agent':'Woxiangnile/1.0'},signal:AbortSignal.timeout(6000),redirect:'manual'
   })
   if(r.ok){
    for(const f of (await r.json()).features){
     const [x,y]=f.geometry.coordinates
     if(!Number.isFinite(x)||!Number.isFinite(y)||distance(v,{lat:y,lon:x})>120)continue
     const {name,street,district,city,housenumber,type}=f.properties
     if(!street&&!['house','street','locality'].includes(type))continue
     const detail=[street,housenumber,name].filter(Boolean)
     if(detail.length)return [...new Set([district||city,...detail].filter(Boolean))].join(' · ').slice(0,55)+'附近'
    }
   }
  }catch{ /* Coordinates are always available, even offline. */ }
 }
 return lat+'°, '+lon+'°'
}
export function notice(id,nickname,event,v,label){
 const time=new Date((v.t+28800)*1000).toISOString().slice(11,16)
 const text=event==='arrival'?'到达了'+label+'（'+time+' 起已停留至少 5 分钟）':'离开了'+label
 return JSON.stringify({body:nickname+text,person:id,t:v.t})
}
export async function checkVisit(sql,id,p,config,origin){
 if(!usable(p,Date.now()/1000))return
 const prefs=await sql('SELECT * FROM visits WHERE person=?',id).first()
 if(!prefs||p.t<=prefs.stamp)return
 const {state,event,visit}=advance(JSON.parse(prefs.state),p)
 const updated=await sql('UPDATE visits SET state=?,stamp=? WHERE person=? AND stamp=? AND NOT EXISTS (SELECT 1 FROM points WHERE person=? AND t>?)',JSON.stringify(state),p.t,id,prefs.stamp,id,p.t).run()
 if(!event||!updated.meta.changes)return
 let label=visit.label
 if(!label)label=await locate(visit,prefs)
 if(event==='arrival'){
  await sql("UPDATE visits SET state=json_set(state,'$.label',?) WHERE person=? AND json_extract(state,'$.t')=?",label,id,visit.t).run()
 }
 const active=await sql('SELECT COALESCE(c.nickname,v.nickname) AS nickname FROM visits v LEFT JOIN chat_profiles c ON c.person=v.person WHERE v.person=?',id).first()
 if(!active)return
 const msg=notice(id,active.nickname,event,visit,label)
 await sql('INSERT OR IGNORE INTO messages(person,nickname,kind,body,created,visit,nonce) VALUES(?,?,?,?,?,?,?)',id,active.nickname,event,label,p.t,visit.t,event+':'+visit.t).run()
 return sendToPartner(sql,id,msg,config,origin)
}

export function partner(id){
 if(id==='A')return 'B'
 if(id==='B')return 'A'
 throw Error('Unknown device')
}

export async function sendToPartner(sql,source,message,config,origin){
 const row=await sql('SELECT * FROM visit_receivers WHERE person=?',partner(source)).first()
 if(!row)return null
 const r=await publish(JSON.parse(row.subscription),message,config.vapid,origin)
 if([404,410].includes(r.status))await sql('DELETE FROM visit_receivers WHERE person=? AND subscription=?',row.person,row.subscription).run()
 return r.status
}

// Run synthetic fixes entirely in memory. Simulation clicks open the home page.
export function simulateVisit(source,phase){
 const start=Math.floor(Date.now()/1000)-320
 let state={}
 for(let i=0;i<=320;i+=8){
  const step=advance(state,{lat:i<312?30:30.004,lon:120,t:start+i,acc:6})
  state=step.state
  if(step.event===phase){
   const msg=notice(source,'【模拟测试】手机 '+source+' ',phase,step.visit,'市图书馆')
   return JSON.parse(msg).body
  }
 }
 throw Error('No simulated event')
}
