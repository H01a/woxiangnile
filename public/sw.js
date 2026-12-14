self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(clients.claim()))
self.onpush=e=>{
 const raw=e.data?.text()||'收到新消息'
 let body=raw,url='/',tag
 try{
  const v=JSON.parse(raw)
  if(v.offline===true&&typeof v.body==='string'){body=v.body;tag='offline'}
  else if(v.chat===true&&typeof v.body==='string'){body=v.body;url='/#chat'}
  else if(['A','B'].includes(v.person)&&Number.isSafeInteger(v.t)&&typeof v.body==='string'){
   body=v.body
   url='/#visit/'+v.person+'/'+v.t
  }
 }catch{ /* Test pushes use plain text. */ }
 e.waitUntil(self.registration.showNotification('情侣小家',{body,icon:'/lulu-192.png',data:{url},...(tag?{tag}:{})}))
}
self.onnotificationclick=e=>{
 e.notification.close()
 e.waitUntil(clients.openWindow(e.notification.data?.url||'/'))
}
