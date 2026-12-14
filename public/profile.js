const profile=(()=>{
 const el=id=>document.getElementById(id)
 const ids=['A','B']
 const names={A:'小情',B:'小侣'},images={},versions={}
 const name=id=>names[id]
 function fill(n,id){
  n.replaceChildren()
  if(images[id]){
   const img=new Image()
   img.alt='';img.src=images[id];n.append(img)
  }else{
   const chars=Array.from(names[id])
   n.textContent=names[id].startsWith('手机 ')?id:chars.length===2?names[id]:chars[0]
   n.classList.toggle('two',Array.from(n.textContent).length===2)
  }
 }
 function avatar(id){
  const n=document.createElement('i')
  n.className='portrait '+id;n.dataset.avatar=id;fill(n,id)
  return n
 }
 function label(id){
  const n=document.createElement('b')
  n.dataset.profileName=id;n.textContent=names[id]
  return n
 }
 function repaint(id){
  for(const n of document.querySelectorAll('[data-avatar="'+id+'"]'))fill(n,id)
  for(const n of document.querySelectorAll('[data-profile-name="'+id+'"]'))n.textContent=names[id]
 }
 function apply(data){
  if(!data||!who)return
  for(const id of ids){
   const {name,rev}=data[id]
   if(names[id]!==name){names[id]=name;repaint(id)}
   el('person').querySelector('[value="'+id+'"]').textContent=name
   if(versions[id]===rev)continue
   versions[id]=rev
   delete images[id];repaint(id)
   if(!rev)continue
   request('/avatar?id='+id).then(r=>{
    if(versions[id]!==rev)return
    if(r.rev!==rev){delete versions[id];return}
    images[id]=r.image;repaint(id)
   }).catch(()=>{if(versions[id]===rev)delete versions[id]})
  }
  el('status').textContent='本机 · '+names[who]
  el('identity').textContent=names[who]+' · 已配对'
  el('profile').hidden=false
  if(!dirty){
   el('displayName').value=names[who]
   if(el('photo').firstChild?.dataset.avatar!==who)el('photo').replaceChildren(avatar(who))
  }
 }
 const canvas=el('crop'),ctx=canvas.getContext('2d')
 let source,dx=0,dy=0,scale=1,dirty=false,remove=false,drag,loading=false
 const feedback=text=>el('profileMsg').textContent=text
 function draw(){
  const w=source.naturalWidth*scale,h=source.naturalHeight*scale
  dx=Math.min((w-256)/2,Math.max((256-w)/2,dx))
  dy=Math.min((h-256)/2,Math.max((256-h)/2,dy))
  ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256)
  ctx.drawImage(source,(256-w)/2+dx,(256-h)/2+dy,w,h)
 }
 function reset(){
  source=null;drag=null;remove=false;dirty=false
  el('cropBox').hidden=true;el('photo').hidden=false
  el('displayName').value=names[who]
  el('photo').replaceChildren(avatar(who))
 }
 el('displayName').oninput=()=>{dirty=true;feedback('')}
 el('choose').onclick=()=>el('upload').click()
 el('upload').onchange=async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  if(file.size>25000000||file.type==='image/svg+xml')return feedback('请选择小于 25 MB 的照片')
  const url=URL.createObjectURL(file)
  loading=true;feedback('正在读取照片…')
  try{
   const img=new Image();img.src=url;await img.decode()
   source=img;dirty=true;remove=false;dx=dy=0;el('zoom').value=1
   scale=256/Math.min(img.naturalHeight,img.naturalWidth)
   draw();el('photo').hidden=true;el('cropBox').hidden=false;feedback('拖动照片调整位置，滑动缩放后保存。')
  }catch{feedback('无法读取照片，请尝试 JPEG 或 PNG。')}
  finally{loading=false;URL.revokeObjectURL(url)}
 }
 el('zoom').oninput=e=>{
  const next=256*e.target.value/Math.min(source.naturalHeight,source.naturalWidth)
  dx*=next/scale;dy*=next/scale;scale=next;draw()
 }
 canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,dx,dy}
 }
 canvas.onpointermove=e=>{
  if(!drag||!canvas.hasPointerCapture(e.pointerId))return
  const factor=256/canvas.clientWidth
  dx=drag.dx+(e.clientX-drag.x)*factor;dy=drag.dy+(e.clientY-drag.y)*factor
  draw()
 }
 canvas.onlostpointercapture=()=>{drag=null}
 el('removePhoto').onclick=()=>{
  source=null;dirty=remove=true
  el('photo').hidden=false;el('cropBox').hidden=true
  const n=document.createElement('i');n.className='portrait '+who
  n.textContent=Array.from(el('displayName').value.trim())[0]||who
  el('photo').replaceChildren(n);feedback('保存后将使用文字头像。')
 }
 el('undoProfile').onclick=()=>{reset();feedback('')}
 el('editProfile').onsubmit=async e=>{
  e.preventDefault()
  if(loading||!who)return
  const body={name:el('displayName').value.trim()}
  if(!body.name)return feedback('请填写昵称')
  if(remove)body.avatar=null
  if(source){
   for(const q of [.88,.76,.62,.48]){
    body.avatar=canvas.toDataURL('image/jpeg',q)
    if(body.avatar.length<=96000)break
   }
  }
  el('saveProfile').disabled=true;feedback('正在保存…')
  try{
   const r=await request('/profile',body)
   dirty=false;apply(r.profiles)
   if(body.avatar){images[who]=body.avatar;repaint(who)}
   reset();feedback('已保存，地图和想你已同步。')
  }catch(e){feedback(e.message)}
  finally{el('saveProfile').disabled=false}
 }
 return {avatar,label,apply,name}
})()
