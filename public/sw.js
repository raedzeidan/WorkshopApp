/* App shell only. Never cache authenticated API responses or vehicle data. */
const VERSION = '__WORKSHOP_BUILD_VERSION__';
const CACHE = 'workshop-shell-' + VERSION;
const ROOT = new URL('./', self.location.href);
const PRECACHE = ['','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','icons/apple-touch-icon.png', /* BUILD_ASSETS */];
const assetUrl = path => new URL(path, ROOT).href;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE.map(assetUrl));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('workshop-shell-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname) || req.headers.has('authorization')) return;
  const rel = url.pathname.slice(ROOT.pathname.length);
  if (req.mode === 'navigate' && (rel === '' || rel === 'index.html')) {
    event.respondWith((async () => {
      try { const response = await fetch(req); if(response.ok) return response; } catch {}
      return (await (await caches.open(CACHE)).match(assetUrl(''))) || Response.error();
    })());
    return;
  }
  if (!/^(assets\/|icons\/|fonts\/)/.test(rel) && rel !== 'manifest.webmanifest') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    const response = await fetch(req);
    if (response.ok && response.type === 'basic') await cache.put(req,response.clone());
    return response;
  })());
});

self.addEventListener('push',event=>{
 let data={title:'WorkshopApp',body:'New workshop notification'};
 try{data={...data,...event.data.json()}}catch{}
 event.waitUntil(self.registration.showNotification(data.title,{body:data.body,icon:assetUrl('icons/icon-192.png'),badge:assetUrl('icons/icon-192.png'),silent:false,data:{url:assetUrl('')}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=clients.find(c=>c.url.startsWith(ROOT.href));
  if(existing){await existing.focus();existing.postMessage({type:'workshop-open-notifications'});}
  else await self.clients.openWindow(assetUrl('')+'?notifications=1');
 })());
});
