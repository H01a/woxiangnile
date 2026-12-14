import fs from 'node:fs'
fs.mkdirSync('dist',{recursive:true})
for(const file of ['lulu-180.png','lulu-192.png','lulu-512.png','door.webp','tabs.webp','index.html','app.js','room.js','profile.js','style.css','icon.png','app.webmanifest','sw.js'])
 fs.copyFileSync('public/'+file,'dist/'+file)
for(const file of ['leaflet.css','leaflet.js'])
 fs.copyFileSync('node_modules/leaflet/dist/'+file,'dist/'+file)
