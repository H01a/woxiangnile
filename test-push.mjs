import worker from './worker.mjs'
import {generateVAPIDKeys} from 'web-push'
import {randomBytes} from 'node:crypto'
export default {async fetch(){
 globalThis.fetch=async req=>new Response(null,{status:req.redirect==="manual" && req.headers.has("Authorization") && (await req.arrayBuffer()).byteLength>100 ?201:400})
 const sub={endpoint:'https://web.push.apple.com/test',keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}}
 const config={A:'demo',vapid:generateVAPIDKeys()}
 return worker.fetch(new Request('https://home.example.org/test',{method:'POST',headers:{Authorization:'Bearer demo'},body:JSON.stringify(sub)}),{HOME_CONFIG:JSON.stringify(config)})
}}
