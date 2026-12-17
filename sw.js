// Service worker: rende l'app installabile e usabile offline.
// Pagina e version.json: prima la rete (così gli aggiornamenti arrivano subito), poi la cache.
// Immagini, font e librerie: prima la cache.
const CACHE='grimorio-cache-v1';
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','index.html','manifest.json','img/sfondo.jpg','img/logo.webp','img/logo-piccolo.webp','img/icon-192.png','img/icon-512.png'])));
  self.skipWaiting();
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))));
  self.clients.claim();
});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return;
  const u=new URL(r.url);
  // anche i file della stanza (js/): prima la rete, così le correzioni arrivano subito
  const fresh=r.mode==='navigate'||u.pathname.endsWith('index.html')||u.pathname.endsWith('version.json')||(u.origin===location.origin&&u.pathname.includes('/js/'));
  if(fresh){
    e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c));return res}).catch(()=>caches.match(r).then(m=>m||caches.match('./'))));
  }else{
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res})));
  }
});
