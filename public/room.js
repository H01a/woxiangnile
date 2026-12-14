const room=(()=>{
 const el=id=>document.getElementById(id)
 const log=el('messages'),scroll=el('scroll'),draft=el('draft')
 let generation=0,active=false,loading=false,refreshAgain=false,initialized=false
 let first=0,last=0,seen=0,ack=0,subscribed=false,retry,interval
 function node(tag,cls,text){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n
 }
 function view(m){
  const stamp=bj(m.created).slice(0,19).replace('T',' ')
  const date=node('time','',stamp)
  date.dateTime=new Date(m.created*1000).toISOString()
  const fake=m.nickname.startsWith('【模拟测试】')
  const username=fake?document.createTextNode(m.nickname):profile.label(m.person)
  if(m.kind==='text'){
   const wrap=node('div','chatRow'+(m.person===who?' mine':''),'')
   const author=node('div','author','')
   author.append(username,date)
   if(!fake)wrap.append(profile.avatar(m.person))
   wrap.append(author,node('div','bubble',m.body))
   return wrap
  }
  const heart=m.kind==='miss'
  const wrap=node('div','event '+m.kind,'')
  const text=heart?'想你了':(m.kind==='arrival'?' 到达了 ':' 离开了 ')+m.body
  const linked=!heart&&Number.isSafeInteger(m.visit)&&m.visit>0
  const label=node(linked?'button':'div','eventText','')
  if(heart)label.append('♥  ')
  label.append(username,text)
  if(linked)label.onclick=()=>{
   el('person').value=m.person;el('date').value=bj(m.visit).slice(0,10)
   show('replay',m.visit)
  }
  wrap.append(label,date)
  return wrap
 }
 function bottom(){scroll.scrollTop=scroll.scrollHeight;el('jump').hidden=true}
 function nearEnd(){return scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<70}
 scroll.onscroll=()=>{if(nearEnd())el('jump').hidden=true}
 el('jump').onclick=bottom
 function render(rows,prepend=false,force=false){
  if(!rows.length)return
  const tail=nearEnd(),height=scroll.scrollHeight
  const fragment=document.createDocumentFragment()
  for(const m of rows){
   fragment.append(view(m))
   if(m.person!==who&&m.kind==='text')ack=Math.max(ack,m.id)
  }
  if(prepend)log.prepend(fragment)
  else log.append(fragment)
  first=first?Math.min(first,rows[0].id):rows[0].id
  last=Math.max(last,rows.at(-1).id)
  el('empty').hidden=true
  if(prepend)scroll.scrollTop+=scroll.scrollHeight-height
  else if(force||tail)bottom()
  else el('jump').hidden=false
 }
 function updateButton(){
  el('chatPush').textContent=subscribed?'关闭聊天提醒':'开启聊天提醒'
 }
 function state(text){el('roomState').textContent=text}
 async function poll(force=false){
  if(!active||document.hidden)return
  if(loading){refreshAgain=true;return}
  loading=true
  const token=generation
  try{
   const r=await request(initialized?'/chat?after='+last:'/chat')
   if(token!==generation||document.hidden)return
   if(!initialized){
    paired(r);latest.alerts=r.alerts
    const partner=who==='A'?'B':'A'
    el('roomTitle').replaceChildren('和',profile.label(partner),'的对话')
    el('partnerPhoto').replaceChildren(profile.avatar(partner))
    subscribed=r.subscribed;updateButton()
    el('older').hidden=!r.more
    el('empty').hidden=!!r.rows.length
    el('send').disabled=el('miss').disabled=el('breakup').disabled=el('chatPrefs').disabled=false
   }else if(r.more)refreshAgain=true
   profile.apply(r.profiles)
   render(r.rows,false,force||!initialized)
   initialized=true
   state(subscribed?'聊天提醒已开启':'点右侧 ··· 开启聊天提醒')
   if(ack>seen&&active&&!document.hidden){
    const id=ack
    await request('/chat',{action:'seen',id})
    if(token===generation)seen=id
   }
  }catch{if(token===generation)state('连接中断，正在重试…')}
  finally{
   if(token===generation){
    loading=false
    if(refreshAgain){refreshAgain=false;poll(true)}
   }
  }
 }
 el('older').onclick=async()=>{
  const token=generation
  el('older').disabled=true
  try{
   const r=await request('/chat?before='+first)
   if(token!==generation)return
   render(r.rows,true);el('older').hidden=!r.more
  }catch(e){state(e.message)}
  finally{el('older').disabled=false}
 }
 function report(text){el('sent').textContent=text}
 async function sendMessage(kind){
  const body=kind==='text'?draft.value.trim():''
  if(!initialized||kind==='text'&&!body)return
  const token=generation
  const packet=retry?.kind===kind&&retry.body===body?retry:{kind,body,nonce:crypto.randomUUID()}
  el('send').disabled=el('miss').disabled=el('breakup').disabled=true
  report('发送中…')
  try{
   await request('/chat',packet)
   retry=null
   if(kind==='text'&&draft.value.trim()===body){draft.value='';draft.oninput()}
   if(token===generation){report(kind==='breakup'?'':kind==='miss'?'心意已送出':'已发送');poll(true)}
  }catch{retry=packet;report('发送失败，请重试')}
  finally{if(token===generation)el('send').disabled=el('miss').disabled=el('breakup').disabled=false}
 }
 el('compose').onsubmit=e=>{e.preventDefault();sendMessage('text')}
 draft.oninput=()=>{draft.style.height='auto';draft.style.height=Math.min(98,draft.scrollHeight+2)+'px'}
 draft.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!el('send').disabled){e.preventDefault();sendMessage('text')}
 }
 el('miss').onclick=()=>sendMessage('miss')
 el('breakup').onclick=()=>sendMessage('breakup')
 el('chatPrefs').onclick=()=>{el('prefs').hidden=!el('prefs').hidden}
 el('profileLink').onclick=()=>show('settings')
 el('chatPush').onclick=async()=>{
  el('chatPush').disabled=true
  try{
   await request('/chat',subscribed?{action:'unsubscribe'}:{action:'subscribe',sub:await subscription()})
   subscribed=!subscribed;updateButton();report(subscribed?'已开启聊天提醒':'已关闭聊天提醒')
   el('prefs').hidden=true;poll()
  }catch(e){report(e.message)}
  finally{el('chatPush').disabled=false}
 }
 function layout(){
  if(!active)return
  const vp=window.visualViewport
  document.body.classList.toggle('keyboard',!!vp&&vp.height<innerHeight*0.8)
  const main=document.querySelector('main')
  main.style.setProperty('--roomHeight',(vp?.height||innerHeight)+'px')
  main.style.setProperty('--roomTop',(vp?.offsetTop||0)+'px')
 }
 window.visualViewport?.addEventListener('resize',layout)
 window.visualViewport?.addEventListener('scroll',layout)
 document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden)poll()})
 return {
  open(){
   generation++;active=true;loading=initialized=refreshAgain=false
   first=last=ack=seen=0;log.replaceChildren()
   el('send').disabled=el('miss').disabled=el('breakup').disabled=el('chatPrefs').disabled=true
   el('roomTitle').textContent='想你'
   el('jump').hidden=el('older').hidden=el('empty').hidden=el('prefs').hidden=true
   state('正在连接…');report('');layout();poll();interval=setInterval(()=>poll(),2500)
  },
  close(){active=false;generation++;clearInterval(interval);draft.blur()}
 }
})()
