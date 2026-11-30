const CACHE='ghetto-shell-v41';
const APP='/app.js?v=36';
const FILES=['/','/index.html','/styles.css?v=38',APP,'/manifest.webmanifest','/icon.svg'];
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
self.addEventListener('message',event=>{
  const data=event.data||{};
  if(data.type!=='SYNC_UNREAD_GROUPS')return;
  const unreadTags=new Set((Array.isArray(data.groupIds)?data.groupIds:[]).map(id=>'ghetto-'+String(id)));
  event.waitUntil(self.registration.getNotifications().then(notifications=>{
    notifications.forEach(notification=>{
      if(notification.tag?.startsWith('ghetto-')&&!unreadTags.has(notification.tag))notification.close();
    });
  }));
});
self.addEventListener('push',event=>{
  let data={};try{data=event.data?.json()||{}}catch{data={body:event.data?.text()||'Tienes una novedad en Ghetto'}}
  const badgeCount=Number(data.unreadCount);
  let badgeUpdate=Promise.resolve();
  if(Number.isSafeInteger(badgeCount)&&badgeCount>=0){
    try{
      if(badgeCount>0&&typeof self.navigator?.setAppBadge==='function')badgeUpdate=self.navigator.setAppBadge(badgeCount).catch(()=>{});
      else if(typeof self.navigator?.clearAppBadge==='function')badgeUpdate=self.navigator.clearAppBadge().catch(()=>{});
    }catch(error){badgeUpdate=Promise.resolve()}
  }
  const notification=self.registration.showNotification(data.title||'Ghetto',{
    body:data.body||'Tienes un mensaje nuevo',
    icon:'/icon.svg',
    badge:'/icon.svg',
    tag:data.tag||'ghetto-notification',
    data:{url:data.url||'/'},
    renotify:false
  });
  event.waitUntil(Promise.all([notification,badgeUpdate]));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'/',self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{
    for(const client of clients){if('focus'in client){client.navigate(target);return client.focus()}}
    return self.clients.openWindow(target)
  }));
});
