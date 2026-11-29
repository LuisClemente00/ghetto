const CACHE='ghetto-shell-v38';
const APP='/app.js?v=34';
const FILES=['/','/index.html','/styles.css?v=37',APP,'/manifest.webmanifest','/icon.svg'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin===location.origin&&url.pathname.startsWith('/.netlify/functions/')){event.respondWith(fetch(event.request));return}
  if(url.origin===location.origin&&url.pathname==='/app.js'){
    event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}return response}).catch(()=>caches.match(APP)));return
  }
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{if(url.origin===location.origin){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}return response}).catch(()=>caches.match('/index.html'))))
});
self.addEventListener('push',event=>{
  let data={};try{data=event.data?.json()||{}}catch{data={body:event.data?.text()||'Tienes una novedad en Ghetto'}}
  event.waitUntil(self.registration.showNotification(data.title||'Ghetto',{
    body:data.body||'Tienes un mensaje nuevo',
    icon:'/icon.svg',
    badge:'/icon.svg',
    tag:data.tag||'ghetto-notification',
    data:{url:data.url||'/'},
    renotify:false
  }))
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'/',self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{
    for(const client of clients){if('focus'in client){client.navigate(target);return client.focus()}}
    return self.clients.openWindow(target)
  }))
});
