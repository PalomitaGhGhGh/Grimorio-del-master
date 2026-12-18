// Service worker: rende l'app installabile e usabile offline.
// Serve SEMPRE dalla sua cache: gli aggiornamenti li porta js/aggiorna.js, che scarica solo i file
// cambiati da GitHub e li mette in questa stessa cache (tutto o niente). Così pagina e codice sono sempre
// della stessa versione, anche nei minuti in cui GitHub Pages non si è ancora aggiornato.
// Librerie e caratteri da altri siti (three.js, Google Fonts): prima la cache, come prima.
const CACHE='grimorio-app';
const FILE=['./','index.html','manifest.json','version.json','img/sfondo.jpg','img/logo.webp','img/logo-piccolo.webp','img/icon-192.png','img/icon-512.png',
  'js/lib/peerjs.min.js','js/stanza.js','js/ridisegno.js','js/stanza-grimorio.js','js/mappa-gesti.js','js/tavola-atelier.js','js/partite.js','js/aggiorna.js'];
// Installazione: aggiunge solo i file che mancano (non sovrascrive quelli portati da un aggiornamento).
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all(FILE.map(f=>c.match(f).then(m=>m||c.add(new Request(f,{cache:'reload'})))))));
  self.skipWaiting();
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))));
  self.clients.claim();
});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return;
  const u=new URL(r.url);
  const mio=u.origin===location.origin;
  if(!mio&&!/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(u.host))return; // GitHub, PeerJS ecc.: rete normale
  const nav=r.mode==='navigate';
  e.respondWith(caches.match(nav?'./':r,{ignoreSearch:nav}).then(m=>m||fetch(r).then(res=>{
    if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}
    return res;
  }).catch(()=>nav?caches.match('./'):Response.error())));
});
