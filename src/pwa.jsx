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
  window.addEventListener('load',()=>navigator.serviceWorker.register(new URL('sw.js',document.baseURI),{scope:'./'}).catch(error=>console.warn('WorkshopApp service worker:',error)),{once:true});
}
