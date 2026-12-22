// RFC 8291 / RFC 8188 single-record payload; RFC 8292 VAPID authentication.
import {createECDH,createHmac,randomBytes,createCipheriv,createPrivateKey,sign} from 'node:crypto';
const b64=b=>Buffer.from(b).toString('base64url');
const decode=s=>Buffer.from(s,'base64url');
export function validPushEndpoint(value){
 try{const u=new URL(value);return typeof value==='string'&&value.length<=2048&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&(
  u.hostname==='fcm.googleapis.com'||u.hostname==='updates.push.services.mozilla.com'||u.hostname==='web.push.apple.com'||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com'));
 }catch{return false}
}
export function validSubscription(s){
 try{if(!validPushEndpoint(s.endpoint)||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string')return false;
 const key=decode(s.keys.p256dh),auth=decode(s.keys.auth);
 if(key.length!==65||key[0]!==4||auth.length!==16)return false;
 const e=createECDH('prime256v1');e.generateKeys();e.computeSecret(key);return true;
 }catch{return false}
}
export function vapidPublic(secret=process.env.WEB_PUSH_PRIVATE_KEY){if(!secret)return null;const e=createECDH('prime256v1');e.setPrivateKey(decode(secret));return b64(e.getPublicKey());}
const hmac=(key,data)=>createHmac('sha256',key).update(data).digest();
const expand=(key,info,size)=>hmac(key,Buffer.concat([Buffer.from(info),Buffer.from([1])])).subarray(0,size);
export function encryptPush(subscription,payload){
 const ua=decode(subscription.p256dh),auth=decode(subscription.auth),as=createECDH('prime256v1');as.generateKeys();
 const pub=as.getPublicKey(),secret=as.computeSecret(ua),salt=randomBytes(16);
 const ikm=expand(hmac(auth,secret),Buffer.concat([Buffer.from('WebPush: info\0'),ua,pub]),32);
 const prk=hmac(salt,ikm),key=expand(prk,'Content-Encoding: aes128gcm\0',16),nonce=expand(prk,'Content-Encoding: nonce\0',12);
 const data=Buffer.concat([Buffer.from(JSON.stringify(payload)),Buffer.from([2])]);
 if(data.length>4079)throw new Error('oversize push');
 const cipher=createCipheriv('aes-128-gcm',key,nonce),encrypted=Buffer.concat([cipher.update(data),cipher.final(),cipher.getAuthTag()]);
 const rs=Buffer.alloc(4);rs.writeUInt32BE(4096);
 return Buffer.concat([salt,rs,Buffer.from([pub.length]),pub,encrypted]);
}
export function authorization(endpoint,secret=process.env.WEB_PUSH_PRIVATE_KEY){
 const pub=decode(vapidPublic(secret)),jwk={kty:'EC',crv:'P-256',x:b64(pub.subarray(1,33)),y:b64(pub.subarray(33)),d:b64(Buffer.concat([Buffer.alloc(32-decode(secret).length),decode(secret)]))};
 const token=b64(JSON.stringify({typ:'JWT',alg:'ES256'}))+'.'+b64(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://raedzeidan.com'}));
 return 'vapid t='+token+'.'+b64(sign('sha256',Buffer.from(token),{key:createPrivateKey({key:jwk,format:'jwk'}),dsaEncoding:'ieee-p1363'}))+', k='+b64(pub);
}
export async function sendPush(sub,payload){
 if(!validPushEndpoint(sub.endpoint)||!vapidPublic())return 0;
 const res=await fetch(sub.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),headers:{Authorization:authorization(sub.endpoint),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600',Urgency:'high'},body:encryptPush(sub,payload)});
 return res.status;
}
