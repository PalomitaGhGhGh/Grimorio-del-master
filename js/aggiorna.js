/* Aggiornamenti dentro l'app: scarica SOLO i file cambiati e li applica al volo, senza reinstallare.
 * Identico nella Pergamena e nel Grimorio (stesse finestre, stesse regole). Ogni app chiama una volta:
 *   Aggiorna.avvia({ repo: 'proprietario/nome', cartelle: ['index.html', 'js/', ...], cache: 'nome-cache',
 *                    nativo: window.PergamenaAndroid (solo nell'APK), apk: v => 'link diretto all'APK' })
 *
 * Come funziona
 * - Chiede a GitHub l'ultimo commit di main e ne legge version.json (sempre da quel commit esatto,
 *   così non conta il ritardo di GitHub Pages).
 * - Se la versione è più nuova, confronta l'elenco dei file (impronta git di ognuno) con quello installato
 *   e scarica solo quelli diversi.
 * - App web installata (PWA): i file nuovi vanno nella cache del service worker, che serve sempre da lì.
 *   APK: i file vanno nella memoria dell'app (PergamenaAndroid.salvaFile), che li preferisce a quelli dell'APK.
 * - Tutto o niente: se un file non arriva, non si cambia nulla.
 * - Se la versione nuova chiede un "guscio" Android più recente (version.json → "guscio"), propone l'APK.
 */
(function () {
  'use strict';
  const A = window.Aggiorna = {};
  const GUSCIO_WEB = 99; // l'app web non ha guscio: ogni aggiornamento si applica
  let C = null;
  let pronto = null; // { sha, versione, guscio, novita, file: {percorso: {s, n}}, cambiati: [percorsi], peso }

  const vNum = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0);
  const piuNuova = (a, b) => { const x = vNum(a), y = vNum(b); for (let i = 0; i < 3; i++) if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) > (x[i] || 0); return false; };
  const ver = () => (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '0.0.0');
  const h = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const kb = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  const dlg = (t, html) => { if (typeof openDlg === 'function') openDlg(t, html); };
  const corpo = html => { const b = document.querySelector('#dlg .box'); if (b) { const t = b.querySelector('h2'); b.innerHTML = ''; if (t) b.appendChild(t); b.insertAdjacentHTML('beforeend', html); } };
  const segna = nuova => document.querySelectorAll('.ver').forEach(b => b.classList.toggle('new', !!nuova));
  const delWeb = p => C.cartelle.some(c => c.endsWith('/') ? p.startsWith(c) : p === c) && !(C.escludi || []).includes(p);
  const api = p => (C.api || 'https://api.github.com') + '/repos/' + C.repo + p;
  const raw = (sha, p) => (C.raw || 'https://raw.githubusercontent.com') + '/' + C.repo + '/' + sha + '/' + p.split('/').map(encodeURIComponent).join('/');
  const json = async u => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(u + ' → ' + r.status); return r.json(); };
  const guscio = () => { if (!C.nativo) return GUSCIO_WEB; try { return +C.nativo.guscio() || 1; } catch (e) { return 1; } };

  /* Elenco dei file installati: { versione, file: { percorso: impronta } } */
  const CHIAVE = () => 'aggiorna.elenco.' + C.repo;
  function installato() {
    let e = null;
    try { e = JSON.parse(C.nativo ? (C.nativo.elencoInstallato() || 'null') : (localStorage.getItem(CHIAVE()) || 'null')); } catch (x) { e = null; }
    // vale solo se corrisponde alla versione che sta girando davvero
    return e && e.file && e.versione === ver() ? e.file : null;
  }

  async function leggiRemoto() {
    const c = await json(api('/commits/' + (C.ramo || 'main')));
    const v = await json(raw(c.sha, 'version.json'));
    return { sha: c.sha, versione: String(v.version || ''), guscio: +v.guscio || 1, novita: String(v.novita || '') };
  }

  async function leggiAlbero(sha) {
    const t = await json(api('/git/trees/' + sha + '?recursive=1'));
    const file = {};
    for (const x of t.tree || []) if (x.type === 'blob' && delWeb(x.path)) file[x.path] = { s: x.sha, n: x.size || 0 };
    return file;
  }

  /** Controlla se c'è una versione nuova. silenzioso: all'avvio, non dice niente se è tutto a posto. */
  A.controlla = async function (silenzioso) {
    if (!C) return;
    let r;
    try {
      r = await leggiRemoto();
      if (!/^\d+\.\d+\.\d+$/.test(r.versione)) throw new Error('versione');
    } catch (e) {
      if (!silenzioso) dlg('Controllo non riuscito', '<p>Non riesco a sapere se c’è una versione nuova. Controlla la connessione e riprova tra poco.</p><div class="row"><button class="pri" onclick="closeDlg()">Chiudi</button></div>');
      return;
    }
    const nuova = piuNuova(ver(), r.versione);
    // App web appena installata, già all'ultima versione: l'elenco di oggi diventa quello installato.
    if (!nuova && !C.nativo && !installato() && r.versione === ver()) {
      try { const f = await leggiAlbero(r.sha); salvaElencoWeb(r.versione, f); } catch (e) {}
    }
    segna(nuova);
    if (!nuova) {
      if (!silenzioso) dlg('App aggiornata', `<p>Hai già l’ultima versione (v${h(ver())}).</p><div class="row"><button class="pri" onclick="closeDlg()">Chiudi</button></div>`);
      return;
    }
    if (r.guscio > guscio()) {
      // serve un APK nuovo (cambia la parte Android): l'unico caso in cui si riscarica tutto
      if (silenzioso && document.getElementById('dlg')) return;
      const link = C.apk ? C.apk(r.versione) : '';
      dlg('Nuova versione disponibile', `<p>È disponibile la versione <b>v${h(r.versione)}</b> (tu hai la v${h(ver())}).</p><p>Questa volta cambia anche la parte Android: scarica il nuovo APK e installalo sopra questo. I dati restano.</p><div class="row">${link ? `<button class="pri" onclick="Aggiorna.apri('${h(link)}')">Scarica l’APK</button>` : ''}<button onclick="closeDlg()">Più tardi</button></div>`);
      return;
    }
    let file;
    try { file = await leggiAlbero(r.sha); } catch (e) {
      if (!silenzioso) dlg('Controllo non riuscito', '<p>Ho visto la versione nuova ma non riesco a leggere l’elenco dei file. Riprova tra poco.</p><div class="row"><button class="pri" onclick="closeDlg()">Chiudi</button></div>');
      return;
    }
    const prima = installato();
    const cambiati = Object.keys(file).filter(p => !prima || prima[p] !== file[p].s);
    const peso = cambiati.reduce((t, p) => t + file[p].n, 0);
    pronto = Object.assign(r, { file, cambiati, peso });
    if (silenzioso && document.getElementById('dlg')) return; // c'è già un'altra finestra: resta il segno sulla versione
    dlg('Nuova versione disponibile', `<p>È disponibile la versione <b>v${h(r.versione)}</b> (tu hai la v${h(ver())}).</p>${r.novita ? `<p>${h(r.novita)}</p>` : ''}<p class="sub">Si scaricano solo i file cambiati: ${cambiati.length} ${cambiati.length === 1 ? 'file' : 'file'}, ${kb(peso)}. I tuoi dati restano.</p><div class="row"><button class="pri" onclick="Aggiorna.applica()">Aggiorna</button><button onclick="closeDlg()">Più tardi</button></div>`);
  };

  A.apri = function (u) {
    if (C.nativo && C.nativo.apri) C.nativo.apri(u); else window.open(u, '_blank');
  };

  function salvaElencoWeb(versione, file) {
    const f = {}; for (const p in file) f[p] = file[p].s;
    try { localStorage.setItem(CHIAVE(), JSON.stringify({ versione, file: f })); } catch (e) {}
  }

  const tipo = p => {
    const e = (p.split('.').pop() || '').toLowerCase();
    return ({ html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif', ico: 'image/x-icon',
      woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8', webmanifest: 'application/manifest+json' })[e] || 'application/octet-stream';
  };
  function base64(buf) {
    const b = new Uint8Array(buf); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** Scarica i file cambiati e li applica. */
  A.applica = async function () {
    const r = pronto; if (!r) return;
    // pagina web senza service worker (browser normale, o non ancora installato): basta ricaricare
    if (!C.nativo && !(navigator.serviceWorker && navigator.serviceWorker.controller)) { location.reload(); return; }
    corpo(`<p>Scarico la versione <b>v${h(r.versione)}</b>…</p><p class="sub" id="agg-stato">0 di ${r.cambiati.length}</p>`);
    const st = t => { const e = document.getElementById('agg-stato'); if (e) e.textContent = t; };
    try {
      // 1) scarica tutto in memoria (tutto o niente)
      const dati = {}; let fatti = 0;
      const coda = r.cambiati.slice();
      const lavora = async () => {
        while (coda.length) {
          const p = coda.shift();
          const res = await fetch(raw(r.sha, p), { cache: 'no-store' });
          if (!res.ok) throw new Error(p + ' → ' + res.status);
          const b = await res.arrayBuffer();
          if (r.file[p].n && b.byteLength !== r.file[p].n) throw new Error(p + ': dimensione diversa');
          dati[p] = b; st(++fatti + ' di ' + r.cambiati.length);
        }
      };
      await Promise.all([lavora(), lavora(), lavora(), lavora()]);
      st('Applico…');
      // 2) applica
      if (C.nativo) {
        if (!C.nativo.salvaInizio()) throw new Error('memoria');
        for (const p of r.cambiati) if (!C.nativo.salvaFile(p, base64(dati[p]))) throw new Error('salvataggio ' + p);
        const f = {}; for (const p in r.file) f[p] = r.file[p].s;
        if (!C.nativo.salvaFine(JSON.stringify({ versione: r.versione, file: f }))) throw new Error('chiusura');
      } else {
        if ('caches' in window) {
          const cache = await caches.open(C.cache);
          const base = new URL('.', location.href).href;
          for (const p of r.cambiati) {
            const risposta = () => new Response(dati[p], { headers: { 'Content-Type': tipo(p) } });
            await cache.put(base + p, risposta());
            if (p === 'index.html') await cache.put(base, risposta());
          }
        }
        salvaElencoWeb(r.versione, r.file);
      }
      st('Fatto: riavvio…');
      setTimeout(() => location.reload(), 300);
    } catch (e) {
      corpo(`<p>Aggiornamento non riuscito: non ho cambiato niente, l’app resta com’era.</p><p class="sub">${h(e.message || e)}</p><div class="row"><button class="pri" onclick="Aggiorna.applica()">Riprova</button><button onclick="closeDlg()">Chiudi</button></div>`);
    }
  };

  A.avvia = function (cfg) {
    C = cfg;
    window.checkVersion = () => A.controlla(false);
    // all'avvio, con calma: se c'è una versione nuova compare la finestra "Aggiorna"
    setTimeout(() => A.controlla(true), cfg.attesa == null ? 2500 : cfg.attesa);
  };
})();
