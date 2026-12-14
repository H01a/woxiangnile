const $=id=>document.getElementById(id)
const bj=t=>new Date((t+28800)*1000).toISOString()
const today=()=>bj(Date.now()/1000).slice(0,10)
const time=t=>bj(t).slice(11,19)
const position=p=>[p.lat,p.lon]
const accuracy=p=>p?.acc!=null?'精度约 '+Math.round(p.acc)+' 米':''
const map=L.map('map',{zoomControl:false,preferCanvas:true}).setView([31.23,121.47],13)
const layer=L.layerGroup().addTo(map)
const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19,referrerPolicy:'origin'})
let mapReady=false,failed=false,timeout
$('auto').checked=localStorage.basemap!=='off'
function applyTiles(){
 clearTimeout(timeout)
 $('retry').hidden=true
 const enabled=$('auto').checked
 $('tiles').textContent=enabled?'隐藏底图':'显示底图'
 if(!enabled)tiles.remove()
 else if(mapReady&&!map.hasLayer(tiles))tiles.addTo(map)
}
tiles.on('loading',()=>{
 failed=false
 clearTimeout(timeout)
 timeout=setTimeout(()=>{$('retry').hidden=!map.hasLayer(tiles)},10000)
})
tiles.on('tileerror',()=>{failed=true})
tiles.on('load',()=>{
 clearTimeout(timeout)
 $('retry').hidden=!failed||!map.hasLayer(tiles)
})
$('retry').onclick=()=>{tiles.remove();applyTiles()}
$('auto').onchange=()=>{
 localStorage.basemap=$('auto').checked?'on':'off'
 applyTiles()
}
$('tiles').onclick=()=>{$('auto').checked=!$('auto').checked;$('auto').onchange()}
applyTiles()
L.control.scale({imperial:false,maxWidth:80}).addTo(map)
map.on('dragstart',()=>{focusId=null;manualPan=true})
const places=JSON.parse(localStorage.places||'[]')
function placeName(p){
 let best=101,name=''
 for(const place of places){
  const d=map.distance(position(p),position(place))
  if(d<=100&&d<best){best=d;name=place.name}
 }
 return name
}
function listPlaces(){
 $('places').replaceChildren()
 for(const [i,p] of places.entries()){
  const row=document.createElement('div'),label=document.createElement('span'),del=document.createElement('button')
  row.className='row';label.textContent=p.name;del.textContent='移除';del.className='light'
  del.onclick=()=>{places.splice(i,1);localStorage.places=JSON.stringify(places);listPlaces()}
  row.append(label,del);$('places').append(row)
 }
}
listPlaces()
$('savePlace').onclick=()=>show('pick')
$('cancel').onclick=()=>show('settings')
$('save').onclick=()=>{
 const name=prompt('地点名称，例如家、公司')?.trim()
 if(!name)return
 const {lat,lng}=map.getCenter()
 places.push({name:name.slice(0,24),lat,lon:lng})
 localStorage.places=JSON.stringify(places);listPlaces();show('settings')
}
let code=localStorage.code||'',who,key,page='live',version=0,latest={},points=[],timer,focusId,marker
const msg=s=>$('msg').textContent=s
const error=s=>{$('error').hidden=!s;$('error').textContent=s}
const request=async(path,body)=>{
 const r=await fetch(path,{headers:{Authorization:'Bearer '+code,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)})
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'请求失败')
 return data
}
const ids=['A','B']
const slider=$('slider')
$('date').max=$('date').value=today()
const demo=id=>Array.from({length:60},(_,i)=>({t:Date.parse($('date').value+'T09:00:00+08:00')/1000+i*8,lat:31.23+.003*Math.sin(i/9)+i*.0001,lon:121.47+i*.0002+(id==='A'?0:.007),acc:9}))
function center(){
 const coords=page==='live'?ids.filter(id=>!focusId||id===focusId).map(id=>latest[id]).filter(Boolean):points
 if(coords.length){
  map.fitBounds(coords.map(position),{padding:[52,68],maxZoom:16,animate:false})
  if(!mapReady){mapReady=true;applyTiles()}
 }
}
$('center').onclick=()=>{focusId=null;manualPan=false;center()}
function spacePins(){
 if(page!=='live')return
 const {A,B}=latest
 const close=A&&B&&map.latLngToLayerPoint(position(A)).distanceTo(map.latLngToLayerPoint(position(B)))<49
 for(const id of ids){
  const n=document.querySelector('#map .pin.'+id+' .portrait')
  if(!n)continue
  const side=close&&map.latLngToLayerPoint(position(A)).x>map.latLngToLayerPoint(position(B)).x?1:-1
  n.style.transform=close?'translateX('+(id==='A'?side:-side)*23+'px)':''
  n.parentNode.classList.toggle('offsetPin',!!close)
 }
}
map.on('zoomend',spacePins)
function showLive(){
 layer.clearLayers()
 $('people').replaceChildren()
 const age=p=>Math.max(0,Math.floor(Date.now()/1000)-p.t)
 const elapsed=s=>s>=86400?Math.floor(s/86400)+' 天':s>=3600?Math.floor(s/3600)+' 小时':Math.floor(s/60)+' 分钟'
 $('offlineHelp').hidden=!(code&&latest[who]&&age(latest[who])>300)
 for(const id of ids){
  const p=latest[id],old=code&&p&&age(p)>60,offline=old&&age(p)>300
  const row=document.createElement('button')
  row.className='person'+(offline?' offline':old?' delayed':'')
  const stamp=p?bj(p.t).slice(5,16).replace('T',' ')+' · '+accuracy(p):'尚未收到定位'
  const freshness=!p?'未接入':!code?'模拟':old?(offline?'离线 ':'延迟 ')+elapsed(age(p)):age(p)+' 秒前'
  row.classList.toggle('selected',focusId===id)
  const info=document.createElement('div'),detail=document.createElement('small'),ageLabel=document.createElement('em')
  detail.textContent=stamp;ageLabel.textContent=freshness
  if(old||!p)ageLabel.className='old'
  info.append(profile.label(id),who===id?' · 本机':'',detail)
  row.append(profile.avatar(id),info,ageLabel)
  if(p){
   const name=placeName(p)
   if(name)row.querySelector('div').prepend(document.createTextNode(name+' · '))
   if(p.acc>0)L.circle(position(p),{radius:p.acc,color:id==='A'?'#196554':'#bd5636',weight:1,fillOpacity:0.14,interactive:false}).addTo(layer)
   const pin=L.marker(position(p),{title:profile.name(id),alt:profile.name(id),opacity:old ? 0.6 : 1,icon:L.divIcon({className:'pin '+id+(offline?' offline':old?' delayed':''),html:profile.avatar(id),iconSize:[46,46]})}).addTo(layer)
   row.onclick=()=>{focusId=id;$('person').value=id;center();showLive()}
   pin.on('click',row.onclick)
  }else row.onclick=()=>{ $('person').value=id;show('replay') }
  $('people').append(row)
 }
 spacePins()
 const {A,B}=latest
 $('distance').textContent=''
 if(A&&B&&(!code||Math.max(age(A),age(B))<=60)){
  const m=map.distance(position(A),position(B))
  $('distance').textContent='相距约 '+(m<1000?Math.round(m)+' 米':(m/1000).toFixed(1)+' 公里')
 }
}
function paired(result){
   who=result.who;key=result.key;localStorage.code=code
   $('code').value=''
   $('status').className='paired';profile.apply(result.profiles)
   $('tools').hidden=$('erase').hidden=false;$('pair').hidden=true
}
let manualPan=false,pending=false
async function refresh(fit=false){
 if(pending&&!fit)return
 const token=++version
 pending=true
 try{
  const result=code?await request('/latest'):{A:demo('A').at(-1),B:demo('B').at(-1)}
  if(token!==version)return
  error('')
  if(code){
   if(!who)$('person').value=result.who
   paired(result)
  }
  const first=ids.some(id=>!latest[id]&&result[id])
  latest=result
  if(result[who]&&Date.now()/1000-result[who].t<=60&&navigator.serviceWorker){
   navigator.serviceWorker.getRegistration().then(async reg=>{
    if(!reg?.getNotifications)return
    for(const n of await reg.getNotifications({tag:'offline'}))if(n.tag==='offline')n.close()
   }).catch(()=>{})
  }
  if(page==='settings')alertState()
  if(page==='live'){showLive();if(fit||first)center()
   else if(focusId&&latest[focusId])map.panTo(position(latest[focusId]),{animate:false})
   else if(!manualPan&&ids.some(id=>latest[id]&&!map.getBounds().contains(position(latest[id]))))center()}
 }catch(e){
  if(token!==version)return
  if(!who){code='';show('settings')}
  else if(page==='live')showLive()
  error('未能更新位置，'+e.message)
 }finally{if(token===version)pending=false}
}
function stop(){clearInterval(timer);timer=null;$('play').textContent='回放'}
function draw(){
 const p=points[+slider.value]
 $('time').textContent=p?time(p.t):'当天暂无记录'
 $('accuracy').textContent=accuracy(p)
 if(p){
  marker.setLatLng(position(p)).addTo(layer)
  if(!map.getBounds().contains(position(p)))map.panTo(position(p),{animate:false})
  if(placeName(p))$('accuracy').textContent=placeName(p)+' · '+accuracy(p)
 }
}
function showStops(){
 const box=$('stays')
 box.replaceChildren()
 $('extent').textContent=points.length?time(points[0].t)+' — '+time(points.at(-1).t):''
 let start=-1
 const finish=end=>{
  if(start<0||end-start<3)return
  const p=points[start],q=points[end],mins=Math.floor((q.t-p.t)/60)
  if(mins<5)return
  const index=start
  const btn=document.createElement('button')
  btn.className='light wide'
  btn.textContent=(placeName(p)||'可能停留')+' · '+time(p.t).slice(0,5)+' – '+time(q.t).slice(0,5)+' · '+mins+' 分钟'
  btn.onclick=()=>{stop();slider.value=index;map.setView(position(p),17);draw()}
  box.append(btn)
 }
 for(const [i,p] of points.entries()){
  const usable=p.acc!=null&&p.acc<=50
  if(start>=0&&(!usable||p.t-points[i-1].t>120||map.distance(position(points[start]),position(p))>80)){
   finish(i-1);start=-1
  }
  if(start<0&&usable)start=i
 }
 finish(points.length-1)
 if(box.children.length){
  const heading=document.createElement('h3')
  heading.textContent='停留估计 · 5 分钟以上'
  box.prepend(heading)
 }
}
function render(data){
 points=data;layer.clearLayers();showStops()
 const lines=[],gaps=[]
 for(const [i,p] of points.entries()){
  const gap=i?p.t-points[i-1].t:0
  if(i)gaps.push(gap)
  if(!i||gap>120)lines.push([])
  lines.at(-1).push(position(p))
 }
 if(points.length){
  for(const segment of lines){
   if(segment.length===1)L.circleMarker(segment[0],{radius:4,color:'#175849'}).addTo(layer)
  }
  L.polyline(lines,{color:'#175849',weight:5}).addTo(layer)
  marker=L.marker(position(points[0]),{icon:L.divIcon({className:'pin',html:profile.avatar($('person').value),iconSize:[36,36]})})
  center()
 }
 slider.max=Math.max(0,points.length-1);slider.value=slider.max
 $('play').disabled=slider.disabled=points.length<2
 $('download').disabled=!points.length
 gaps.sort((a,b)=>a-b)
 $('stats').textContent=points.length+' 个点'+(gaps.length?' · 间隔中位数 '+gaps[Math.floor(gaps.length/2)]+' 秒 · 最长 '+gaps.at(-1)+' 秒':'')
 draw()
}
async function loadDay(target){
 stop();render([]);error('')
 const token=++version
 if(!$('date').value)return
 if(!code)return render(demo($('person').value))
 $('time').textContent='正在读取…'
 const path='/day?person='+$('person').value+'&date='+$('date').value
 const all=[]
 try{
  while(token===version){
   const r=await request(path+'&after='+(all.at(-1)?.t||0))
   if(token===version&&!all.length){paired(r);latest.alerts=r.alerts}
   all.push(...r.points)
   if(!r.more)break
  }
  if(token===version){
   render(all)
   if(typeof target==='number'){
    const i=all.findIndex(p=>p.t===target)
    if(i<0)error('这条停留记录已不可用')
    else{slider.value=i;map.setView(position(all[i]),17,{animate:false});draw()}
   }
  }
 }catch(e){if(token===version){$('time').textContent='读取失败';error(e.message)}}
}
function show(next,target){
 if(page==='chat')room.close()
 version++;pending=false;stop();error('');page=next
 document.body.classList.toggle('chatting',next==='chat')
 document.body.dataset.view=next
 $('pageTitle').textContent=({live:'情侣小家',replay:'足迹日记',settings:'我的小窝',pick:'标记地点'})[next]||'情侣小家'
 $('location').hidden=['settings','chat'].includes(next)
 $('cross').hidden=next!=='pick'
 for(const id of ['live','replay','chat','settings','pick'])$(id).hidden=id!==next
 $('filters').hidden=next!=='replay'
 document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.page===next?'page':'false'))
 window.scrollTo(0,0)
 if(next==='chat'){
  if(!code){show('settings');msg('输入配对码后，就可以和对方聊天了。');return}
  room.open();return
 }
 if(next==='settings'){if(code&&!who)refresh(true);else alertState();return}
 map.invalidateSize()
 if(next==='pick'){if(!mapReady){mapReady=true;applyTiles()}return}
 manualPan=false
 $('date').max=today()
 if(next==='replay')loadDay(target)
 else{layer.clearLayers();focusId=null;refresh(true)}
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.page))
$('status').onclick=()=>show('settings')
$('history').onclick=()=>{$('date').value=today();show('replay')}
$('date').onchange=$('person').onchange=loadDay
$('pair').onsubmit=e=>{e.preventDefault();code=$('code').value.trim();if(code)show('live')}
slider.oninput=()=>{stop();draw()}
$('play').onclick=()=>{
 if(timer)return stop()
 if(slider.value===slider.max)slider.value=0
 draw();$('play').textContent='暂停'
 timer=setInterval(()=>{slider.value=+slider.value+Number($('speed').value);draw();if(slider.value===slider.max)stop()},140)
}
$('download').onclick=()=>{
 if(!points.length||!confirm('导出文件中包含精确坐标，请妥善保管。'))return
 const csv=['time_utc,latitude,longitude,accuracy_m',...points.map(p=>[new Date(p.t*1000).toISOString(),p.lat,p.lon,p.acc].join(','))].join('\r\n')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
 a.download='轨迹-'+profile.name($('person').value)+'-'+$('date').value+'.csv'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('logout').onclick=async()=>{
 if(!confirm('断开将清除本机配对和常用地点，并退订提醒。OwnTracks 仍会上传，已开启的停留共享仍会继续。确认断开？'))return
 try{
  await request('/alerts',{action:'offlineOff'})
  await request('/chat',{action:'unsubscribe'})
  if(latest.alerts)await request('/alerts',{action:'unsubscribe'})
 }catch{if(!confirm('退订失败。仍要清除本机配对吗？'))return}
 localStorage.removeItem('places');localStorage.removeItem('code');location.reload()
}
$('erase').onclick=async()=>{
 if(who&&confirm('永久删除'+profile.name(who)+' 全部日期的记录？会同时删除聊天中的本人到离记录、停留状态和云端提醒设置。请先暂停 OwnTracks 上传。')){
 try{await request('/delete',{confirm:who});latest={alerts:latest.alerts};points=[];layer.clearLayers();msg('已删除');alertState()}catch(e){msg(e.message)}
 }}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js')
async function subscription(){
 if(!key||!window.Notification||!window.PushManager)throw Error('请从 iPhone 主屏幕打开已配对的 HTTPS 应用')
 if(await Notification.requestPermission()!=='granted')throw Error('未开启通知权限')
 const reg=await navigator.serviceWorker.ready
 return await reg.pushManager.getSubscription()||reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
}
$('notify').onclick=async()=>{
 try{await request('/test',await subscription());msg('推送服务已接受请求，请核对系统通知。')}
 catch(e){msg(e.message)}
}
let alerts={}
const controls=['offlineToggle','shareVisits','stopVisits','receive']
function lockAlerts(lock){for(const id of controls)$(id).disabled=lock}
async function alertState(){
 $('offlineSettings').hidden=$('alerts').hidden=!latest.alerts
 if(!latest.alerts)return
 lockAlerts(true)
 try{
  alerts=await request('/alerts')
  $('offlineToggle').textContent=alerts.offline?'已开启 · 点击关闭':'开启本机定位离线提醒'
  $('offlineToggle').setAttribute('aria-pressed',String(alerts.offline))
  $('alertState').textContent=(alerts.sharing?'已共享 · '+(alerts.stopped?'已确认停留':'等待停留')+' · '+alerts.placeCount+' 个常用地点':'未共享停留事件')+(alerts.receiving?' · 只接收对方':' · 未订阅')
  $('lookup').checked=alerts.lookup
  $('syncNames').checked=alerts.placeCount>0
  $('shareVisits').textContent=alerts.sharing?'保存共享设置':'开启我的停留共享'
  $('stopVisits').hidden=!alerts.sharing
  $('receive').textContent=alerts.receiving?'退订提醒':'接收对方提醒'
  lockAlerts(false)
 }catch(e){$('feedback').textContent=e.message}
}
async function updateAlert(action,opts={}){
 lockAlerts(true)
 try{
  const sub=action==='subscribe'?await subscription():undefined
  await request('/alerts',{action,sub,...opts})
  $('feedback').textContent='已更新'
 }catch(e){$('feedback').textContent=e.message}
 await alertState()
}
$('offlineToggle').onclick=async()=>{
 lockAlerts(true)
 try{
  const on=!alerts.offline
  await request('/alerts',on?{action:'offlineOn',sub:await subscription()}:{action:'offlineOff'})
  $('offlineMsg').textContent=on?'已开启，仅提醒本机。':'已关闭，其他推送不受影响。'
 }catch(e){$('offlineMsg').textContent=e.message}
 await alertState()
}
$('receive').onclick=()=>updateAlert(alerts.receiving?'unsubscribe':'subscribe')
$('stopVisits').onclick=()=>{
 if(confirm('停止推送本机的停留和离开事件，并清除云端提醒设置？'))updateAlert('stopVisits')
}
$('shareVisits').onclick=()=>{
 const lookup=$('lookup').checked,names=$('syncNames').checked
 const detail=(names?'会同步 '+places.length+' 个常用地点到云端。':'')+(lookup?'陌生停留点坐标会发送给 Photon。':'')
 if(confirm('将本机的停留地点和离开事件仅推送到另一台已订阅的手机，锁屏可能显示地点。'+detail+'继续吗？')){
  updateAlert('shareVisits',{lookup,places:names?places:[]})
 }
}
function openVisit(){
 if(location.hash==='#chat'){history.replaceState(null,'','/');show('chat');return true}
 const match=location.hash.match(/^#visit\/([AB])\/(\d{9,10})$/)
 if(!match||!code)return false
 history.replaceState(null,'','/')
 const t=Number(match[2])
 $('date').value=bj(t).slice(0,10)
 $('person').value=match[1]
 show('replay',t)
 return true
}
window.addEventListener('hashchange',openVisit)
if(!openVisit())show('live')
const tick=()=>{if(page==='live'&&code&&!document.hidden)refresh()}
setInterval(tick,5000)
document.addEventListener('visibilitychange',tick)
