import React,{useEffect,useState} from 'react';
import {Download,Share2,WifiOff} from 'lucide-react';

let promptEvent=null;
window.addEventListener('beforeinstallprompt', event=>{
  event.preventDefault();promptEvent=event;window.dispatchEvent(new Event('workshop-install-ready'));
});
window.addEventListener('appinstalled',()=>{promptEvent=null;window.dispatchEvent(new Event('workshop-install-ready'))});
const isStandalone=()=>window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
const isIOS=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
export function InstallApp({lang}){
  const [ready,setReady]=useState(Boolean(promptEvent)),[installed,setInstalled]=useState(isStandalone),[expanded,setExpanded]=useState(false);
  const ar=lang==='ar';
  useEffect(()=>{
    const update=()=>{setReady(Boolean(promptEvent));setInstalled(isStandalone())};
    const media=window.matchMedia('(display-mode: standalone)');
    window.addEventListener('workshop-install-ready',update);media.addEventListener?.('change',update);
    update();return()=>{window.removeEventListener('workshop-install-ready',update);media.removeEventListener?.('change',update)};
  },[]);
  if(installed)return null;
  const install=async()=>{
    if(promptEvent){const deferred=promptEvent;promptEvent=null;setReady(false);try{await deferred.prompt();const choice=await deferred.userChoice;if(choice.outcome==='accepted')setInstalled(true);else setExpanded(true)}catch{setExpanded(true)}}
    else setExpanded(v=>!v);
  };
  return <section className="pwa-install"><button type="button" className="btn secondary" onClick={install} aria-expanded={expanded}><Download size={19}/>{ar?'تثبيت التطبيق على الهاتف':'Install on your phone'}</button>{expanded&&!ready&&<div className="pwa-instructions">{isIOS()?<><Share2 size={18}/><span>{ar?'افتح الرابط في Safari، ثم مشاركة ← إضافة إلى الشاشة الرئيسية.':'Open in Safari, tap Share, then Add to Home Screen.'}</span></>:<span>{ar?'افتح قائمة المتصفح واختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.':'Open the browser menu and choose Install app or Add to Home screen.'}</span>}</div>}</section>
}
export function OfflineBanner({lang}){
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[]);
  return online?null:<div role="status" className="pwa-offline"><WifiOff size={16}/>{lang==='ar'?'لا يوجد اتصال بالإنترنت. يلزم الاتصال لمتابعة العمل.':'Offline. Connect to the internet to continue working.'}</div>
}
export function registerPwa(){
  if(!import.meta.env.PROD||!('serviceWorker' in navigator))return;
  const register=()=>navigator.serviceWorker.register(new URL('sw.js',document.baseURI),{scope:'./'}).catch(error=>console.warn('WorkshopApp service worker:',error));
  if(document.readyState==='complete')register();else window.addEventListener('load',register,{once:true});
}

// Consent is device-level only. The server still applies administrator preferences.
const pushSupported=()=>('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
const keyBytes=key=>Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4)),c=>c.charCodeAt(0));
async function registerPush(api,lang,create=false){
 if(!pushSupported()||Notification.permission!=='granted')return null;
 const registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('PUSH_UNAVAILABLE')),8000))]);
 let subscription=await registration.pushManager.getSubscription();
 if(!subscription&&create){const {publicKey}=await api('/push/key');if(!publicKey)throw new Error('PUSH_UNAVAILABLE');subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(publicKey)});}
 if(subscription)await api('/push/subscribe','POST',{subscription:subscription.toJSON(),lang});
 return subscription;
}
export function syncPush(api,lang){return registerPush(api,lang,false).catch(()=>null)}
export function PushSettings({api,lang,t,user}){
 const [state,S]=useState(''),[busy,B]=useState(false);
 const available=pushSupported();
 const enable=async()=>{B(true);S('');try{
  const permission=await Notification.requestPermission();if(permission!=='granted'){S('pushDenied');return}
  const subscription=await registerPush(api,lang,true);if(!subscription)throw new Error('PUSH_UNAVAILABLE');S('pushEnabled')
 }catch{S('pushUnavailable')}finally{B(false)}};
 const test=async()=>{B(true);S('');try{const sub=await registerPush(api,lang,false);if(!sub)throw new Error('PUSH_UNAVAILABLE');await api('/push/test','POST',{endpoint:sub.endpoint});S('pushTestSent')}catch{S('pushUnavailable')}finally{B(false)}};
 return <section className="panel"><b>{t('deviceNotifications')}</b><small>{t('deviceNotificationsHelp')}</small>{available?<><button className="btn secondary" disabled={busy||!user.notifications} onClick={enable}>{t('enablePush')}</button><button className="btn secondary" disabled={busy||!user.notifications} onClick={test}>{t('testPush')}</button></>:<small>{t('pushInstall')}</small>}{!user.notifications&&<small>{t('pushAdminDisabled')}</small>}{state&&<small role="status">{t(state)}</small>}</section>
}
