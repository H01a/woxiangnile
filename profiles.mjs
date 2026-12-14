export async function profiles(sql){
 const {results}=await sql(`SELECT c.person,c.nickname,a.rev FROM chat_profiles c
 LEFT JOIN avatars a ON a.person=c.person`).all()
 const data={A:{name:'小情'},B:{name:'小侣'}}
 for(const row of results)data[row.person]={name:row.nickname,rev:row.rev}
 return data
}
export async function nameOf(sql,id){
 const profile=await sql('SELECT nickname FROM chat_profiles WHERE person=?',id).first()
 const visit=profile||await sql('SELECT nickname FROM visits WHERE person=?',id).first()
 return visit?.nickname||(id==='A'?'小情':'小侣')
}
export async function saveProfile(sql,db,who,b){
 const name=typeof b.name==='string'?b.name.trim():''
 if(!name||name.length>16||/[\u0000-\u001f]/.test(name))return '请输入 1 至 16 个字符的昵称'
 const changes=[
  sql('INSERT OR REPLACE INTO chat_profiles VALUES(?,?)',who,name),
  sql('UPDATE visits SET nickname=? WHERE person=?',name,who)
 ]
 if(b.avatar===null)changes.push(sql('DELETE FROM avatars WHERE person=?',who))
 else if(b.avatar!==undefined){
  const img=b.avatar
  if(typeof img!=='string'||img.length>96000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(img))return '头像格式或大小不合适'
  changes.push(sql('INSERT OR REPLACE INTO avatars VALUES(?,?,?)',who,crypto.randomUUID(),img))
 }
 await db.batch(changes)
}
