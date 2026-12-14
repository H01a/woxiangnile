import {publish} from './alerts.mjs'

// A delayed fix from the offline queue must not re-arm an existing warning.
export async function recover(sql,person,t,now=Math.floor(Date.now()/1000)){
 if(t<now-60||t>now+10)return
 await sql('UPDATE offline_receivers SET notified=NULL,retry_after=0 WHERE person=? AND (notified IS NOT NULL OR retry_after>0)',person).run()
}

export async function monitor(env,now=Math.floor(Date.now()/1000)){
 const sql=(q,...args)=>env.DB.prepare(q).bind(...args)
 const config=JSON.parse(env.HOME_CONFIG)
 // Claim once across overlapping cron runs. NULL latest time excludes unpaired devices.
 const {results}=await sql(`UPDATE offline_receivers SET notified=?
  WHERE notified IS NULL AND retry_after<=?
  AND (SELECT t FROM points WHERE person=offline_receivers.person ORDER BY t DESC LIMIT 1) < ?
  RETURNING person,subscription`,now,now,now-300).all()
 await Promise.all(results.map(async ({person,subscription})=>{
  const match=[person,subscription,now]
  const guard=' WHERE person=? AND subscription=? AND notified=?'
  const active=await sql('SELECT 1 AS ok FROM offline_receivers'+guard,...match).first()
  if(!active)return
  let status
  try{
   const body='本机定位已超过 5 分钟没有更新。请检查网络，重新打开 OwnTracks 并确认已选择 Move。'
   const r=await publish(JSON.parse(subscription),JSON.stringify({offline:true,body}),config.vapid,env.APP_ORIGIN)
   status=r.status
  }catch{
   // The provider may already have accepted the notification. Avoid a duplicate.
   return
  }
  if([404,410].includes(status))await sql('DELETE FROM offline_receivers'+guard,...match).run()
  else if(status===429||status>=500)await sql('UPDATE offline_receivers SET notified=NULL,retry_after=?'+guard,now+300,...match).run()
 }))
 await sql('INSERT OR REPLACE INTO offline_monitor VALUES (1,?)',now).run()
}
