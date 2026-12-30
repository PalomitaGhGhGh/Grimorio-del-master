/* Stanza di gioco: collegamento tra l'Atelier del master (principale) e i telefoni dei giocatori.
   File identico nell'Atelier delle Mappe (js/stanza.js) e nella Pergamena (js/stanza.js): se lo cambi, copialo nell'altro.

   Come Magic Play&Print: una stella con un capo. L'Atelier in gioco apre la stanza con un codice di 4 lettere,
   i telefoni entrano con quel codice e parlano solo con lui. Il trasporto è WebRTC con PeerJS: internet serve
   per presentarsi (server pubblico gratuito di PeerJS), poi i dati vanno diretti tra i dispositivi.
   Il trasporto sta tutto qui dentro: domani si può cambiare (stanza Cloudflare, Nearby) senza toccare le app.

   Busta di ogni messaggio: { v: 1, tipo, dati, n, t }   (n = numero progressivo di chi manda)
   Tipi in uso:  ciao (telefono → master: chi sono)  ·  benvenuto (master → telefono)  ·  diretto (stato: il master c'è ma il canale diretto non si apre) · tavolo (master → tutti: la mappa
   scheletrica come la vede quel giocatore)  ·  muovi (telefono → master)  ·  scheda (telefono → master: copia della scheda)
   Prove senza internet: ?peer=localhost:9000 usa un server PeerJS locale (npx peer --port 9000). */
(function () {
  const PREFISSO = 'atelier-delle-mappe-v1-';
  const LETTERE_C = 'BCDFGLMNPRSTVZ', LETTERE_V = 'AEIOU';
  const nuovoCodice = () => { const c = () => LETTERE_C[Math.floor(Math.random() * LETTERE_C.length)], v = () => LETTERE_V[Math.floor(Math.random() * LETTERE_V.length)]; return c() + v() + c() + v(); };
  const pulisci = c => String(c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  // Server per il collegamento diretto. Sulla stessa rete Wi-Fi i telefoni Android nascondono il proprio indirizzo
  // (nomi .local) e molti router isolano i dispositivi: allora serve un server "di appoggio" (TURN) che passa i dati.
  // TURN_FISSI: qui va il TURN con account proprio quando c'è (es. Cloudflare o Metered); in più, per le prove,
  // localStorage 'stanza.turn' = JSON [{urls, username, credential}]. 'stanza.soloRelay' = '1' forza il passaggio dal TURN.
  const TURN_FISSI = [];
  const ICE_BASE = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }
  ];
  function configIce() {
    let extra = []; try { extra = JSON.parse(localStorage.getItem('stanza.turn') || '[]'); if (!Array.isArray(extra)) extra = [extra]; } catch (e) { extra = []; }
    const c = { iceServers: extra.concat(TURN_FISSI, ICE_BASE) };
    if (localStorage.getItem('stanza.soloRelay') === '1') c.iceTransportPolicy = 'relay';
    return c;
  }
  function opzioniPeer() {
    const q = new URLSearchParams(location.search).get('peer') || localStorage.getItem('stanza.peer');
    if (!q) return { debug: 0, config: configIce() };
    const [host, port] = q.split(':');
    return { host, port: +port || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', debug: 0, config: configIce() };
  }
  // Strada di riserva: se il collegamento diretto non parte (Wi-Fi che blocca), i messaggi passano da un piccolo
  // server ("relay", WebSocket). RELAY_FISSO = indirizzo del server quando c'è; per le prove localStorage 'stanza.relay'
  // (es. ws://127.0.0.1:9100). Protocollo: /stanza/<CODICE>?ruolo=host&chiave=… oppure ?ruolo=ospite&id=…;
  // ospite → {m}  ·  host → {a:id, m} | {chiudi:id}  ·  server → host {da:id, m} | {esce:id}  ·  server → ospite {m} | {assente:true}
  const RELAY_FISSO = 'wss://stanza-relay.wolve666.workers.dev';
  function relayUrl() { let u = ''; try { u = localStorage.getItem('stanza.relay') || ''; } catch (e) {} return (u || RELAY_FISSO).replace(/\/+$/, ''); }
  // chi apre la stanza tiene sempre la stessa "chiave" col server: se l'app si ricarica (Android la chiude quando
  // si passa a un'altra app, per esempio per mandare il codice), riprende lo stesso codice invece di vederselo occupato
  // dalla sua vecchia sessione e cambiarlo di nascosto (i giocatori restavano fermi su "Collegamento…" col codice vecchio)
  function chiave() { let t = null; try { t = localStorage.getItem('stanza.chiave'); } catch (e) {} if (!t) { t = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); try { localStorage.setItem('stanza.chiave', t); } catch (e) {} } return t; } // memoria piena: si va avanti senza
  // com'è andato il tentativo di collegamento diretto (per il messaggio sul telefono)
  function diagnosi(cc) {
    const pc = cc && cc.peerConnection; if (!pc) return 'nessuna risposta dal master';
    return 'ICE ' + pc.iceConnectionState + ', raccolta ' + pc.iceGatheringState;
  }
  const busta = (n, tipo, dati) => ({ v: 1, tipo, dati, n, t: Date.now() });

  // ---------- Registro del collegamento ----------
  // Solo eventi tecnici con l'orario (niente schede né contenuto dei messaggi), tenuti anche dopo un ricaricamento:
  // dalle app si copia o si condivide per capire dove si ferma il collegamento su un telefono preciso.
  const VERSIONE_STANZA = '5';
  const REG = 'stanza.registro', MAX_REG = 400;
  let registro = []; try { registro = JSON.parse(localStorage.getItem(REG) || '[]'); if (!Array.isArray(registro)) registro = []; } catch (e) { registro = []; }
  let salvaReg = 0;
  function log(t) {
    const d = new Date(), o = n => String(n).padStart(2, '0');
    registro.push(`${o(d.getDate())}/${o(d.getMonth() + 1)} ${o(d.getHours())}:${o(d.getMinutes())}:${o(d.getSeconds())} ${t}`);
    if (registro.length > MAX_REG) registro = registro.slice(-MAX_REG);
    clearTimeout(salvaReg); salvaReg = setTimeout(() => { try { localStorage.setItem(REG, JSON.stringify(registro)); } catch (e) {} }, 300);
  }
  function testoRegistro() {
    const testa = [`Registro stanza (v${VERSIONE_STANZA}) · ${navigator.userAgent}`, `server di riserva: ${relayUrl() || 'nessuno'}${(() => { try { return localStorage.getItem('stanza.soloRelay') === '1' ? ' · soloRelay' : ''; } catch (e) { return ''; } })()}`];
    return testa.concat(registro).join('\n');
  }
  // stati ICE del canale diretto: si segue la connessione appena PeerJS la crea
  function seguiIce(cc, chi) {
    let n = 0; const t = setInterval(() => {
      const pc = cc.peerConnection; if (!pc && ++n < 40) return; clearInterval(t); if (!pc) { log(chi + ': nessuna connessione WebRTC creata'); return; }
      log(`${chi}: ICE ${pc.iceConnectionState}, raccolta ${pc.iceGatheringState}`);
      pc.addEventListener('iceconnectionstatechange', () => log(`${chi}: ICE ${pc.iceConnectionState}`));
      pc.addEventListener('icegatheringstatechange', () => log(`${chi}: raccolta ${pc.iceGatheringState}`));
      pc.addEventListener('icecandidate', e => { if (e.candidate) { const m = / typ (\w+)/.exec(e.candidate.candidate || ''); log(`${chi}: candidato ${m ? m[1] : '?'}${/\.local /.test(e.candidate.candidate || '') ? ' (.local)' : ''}`); } });
      pc.addEventListener('icecandidateerror', e => log(`${chi}: errore candidato ${e.errorCode || ''} ${e.url || ''} ${e.errorText || ''}`.trim()));
    }, 100);
  }

  // ---------- Principale (Atelier del master) ----------
  function apri(codice, f = {}) {
    const dato = !!pulisci(codice); let fissato = dato; // un codice già dato ai giocatori non si cambia più
    codice = pulisci(codice) || nuovoCodice();
    const conn = new Map(); // id telefono → { c, info }
    let peer = null, n = 0, chiusa = false, tentativi = 0;
    const st = { codice, stato: 'apertura', giocatori: () => [...conn.values()].map(x => x.info) };
    const stato = s => { st.stato = s; f.stato && f.stato(s, st); };
    function avvia() {
      log(`master: apro la stanza ${codice}`);
      peer = new Peer(PREFISSO + codice, Object.assign(opzioniPeer(), { token: chiave() }));
      peer.on('open', () => { tentativi = 0; fissato = true; log('master: registrato sul server dei codici'); stato('aperta'); });
      peer.on('connection', c => {
        log('master: un telefono bussa (diretto)'); seguiIce(c, 'master');
        c.on('open', () => log('master: canale diretto aperto'));
        // un telefono bussa: se il canale non si apre entro 15 s lo si dice anche a chi ha aperto la stanza
        f.bussa && f.bussa(c.peer);
        setTimeout(() => { if (!c.open && !chiusa) { log('master: canale diretto non aperto dopo 15 s (' + diagnosi(c) + ')'); f.bloccato && f.bloccato(diagnosi(c)); } }, 15000);
        c.on('data', m => ricevi(c, m, c.peer));
        c.on('close', () => perso(c));
      });
      peer.on('error', e => {
        log('master: errore ' + e.type);
        if (e.type === 'unavailable-id') { // codice già in uso da un'altra stanza: se ne sceglie un altro
          // solo alla prima apertura di un codice nuovo se ne sceglie un altro; dopo, il codice resta (i giocatori
          // lo conoscono e il server di riserva lo usa): prima a volte il Grimorio passava di nascosto a un secondo codice
          if (!fissato && f.codiceOccupato) { try { peer.destroy(); } catch (x) {} codice = st.codice = nuovoCodice(); log('master: codice occupato, passo a ' + codice); f.codiceOccupato(codice); avvia(); return; }
          log('master: codice ancora occupato sul server dei codici, riprovo con lo stesso'); try { peer.destroy(); } catch (x) {} setTimeout(() => { if (!chiusa) avvia(); }, 10000); return;
        }
        if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) riprova();
        f.errore && f.errore(e);
      });
      peer.on('disconnected', () => { if (!chiusa) riprova(); });
    }
    // messaggi in arrivo, dal canale diretto o dal relay (c ha open, send, close in tutti e due i casi)
    function ricevi(c, m, idCanale) {
      if (!m || m.v !== 1) return;
      if (m.tipo === 'ciao') {
        log(`master: ciao da ${(m.dati && (m.dati.pg || m.dati.nome)) || 'un telefono'} (${c.viaServer ? 'server' : 'diretto'})`);
        const info = Object.assign({}, m.dati, { id: m.dati && m.dati.id || idCanale });
        const vecchia = conn.get(info.id); if (vecchia && vecchia.c !== c) try { vecchia.c.close(); } catch (e) {}
        conn.set(info.id, { c, info }); c._id = info.id;
        c.send(busta(++n, 'benvenuto', { codice }));
        f.entra && f.entra(info, st); stato('aperta'); return;
      }
      if (c._id && conn.get(c._id)) f.messaggio && f.messaggio(m, conn.get(c._id).info, st);
    }
    function perso(c) { if (c._id && conn.get(c._id) && conn.get(c._id).c === c) { const info = conn.get(c._id).info; conn.delete(c._id); f.esce && f.esce(info, st); stato('aperta'); } }
    // il relay: chi apre la stanza ci resta sempre agganciato, così i telefoni che non passano dal diretto entrano da lì
    let ws = null; const viaServer = new Map(); // id sul relay → canale finto
    function relay() {
      const url = relayUrl(); if (!url || chiusa || typeof WebSocket === 'undefined') return;
      log('master: mi collego al server di riserva');
      try { ws = new WebSocket(`${url}/stanza/${codice}?ruolo=host&chiave=${encodeURIComponent(chiave())}`); } catch (e) { log('master: server di riserva, errore ' + e.message); return; }
      const w = ws; let ultimo = Date.now(), batti = 0;
      w.onopen = () => { fissato = true; log('master: server di riserva collegato'); ultimo = Date.now();
        // battito: tiene viva la linea e se il server non risponde più per 70 s si richiude e si ricollega
        batti = setInterval(() => { if (w.readyState !== 1) return; if (Date.now() - ultimo > 70000) { log('master: server di riserva muto, mi ricollego'); try { w.close(); } catch (e) {} return; } try { w.send('p'); } catch (e) {} }, 25000); };
      w.onerror = () => log('master: server di riserva, errore di rete');
      w.onmessage = e => {
        ultimo = Date.now();
        let x; try { x = JSON.parse(e.data); } catch (er) { return; }
        if (x.esce) { log('master: un telefono esce dal server'); const c = viaServer.get(x.esce); if (c) { viaServer.delete(x.esce); c.open = false; perso(c); } return; }
        if (!x.da) return;
        let c = viaServer.get(x.da);
        if (!c) {
          const id = x.da;
          c = { open: true, viaServer: true, send: m => { if (w.readyState === 1) w.send(JSON.stringify({ a: id, m })); }, close: () => { c.open = false; viaServer.delete(id); if (w.readyState === 1) w.send(JSON.stringify({ chiudi: id })); } };
          viaServer.set(id, c);
        }
        ricevi(c, x.m, 'srv-' + x.da);
      };
      w.onclose = e => {
        log(`master: server di riserva chiuso (${e.code}${e.reason ? ' ' + e.reason : ''})`); clearInterval(batti);
        for (const c of viaServer.values()) { c.open = false; perso(c); } viaServer.clear();
        if (ws === w) ws = null;
        if (!chiusa && e.code !== 4000) setTimeout(() => { if (!chiusa && !ws) relay(); }, 1500); // 4000 = un'altra copia della stanza ha preso il posto
      };
    }
    function riprova() {
      // il server di PeerJS serve solo a presentarsi: se cade, i giocatori già dentro restano collegati.
      // Si riaggancia in silenzio, senza cambiare lo stato (niente lampeggi nelle app).
      if (chiusa) return; if (!conn.size) stato('rete');
      setTimeout(() => { if (chiusa) return; try { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); else if (!peer || peer.destroyed) avvia(); } catch (e) { avvia(); } }, Math.min(15000, 2000 * ++tentativi));
    }
    avvia(); relay();
    // tornando in primo piano (schermo riacceso, app riaperta) si ricollega subito invece di aspettare
    const sveglia = () => { if (document.visibilityState !== 'visible' || chiusa) return; if (!ws || ws.readyState > 1) { log('master: app di nuovo in primo piano, ricollego il server di riserva'); ws = null; relay(); } if (peer && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch (e) {} };
    document.addEventListener('visibilitychange', sveglia);
    st.invia = (id, tipo, dati) => { const x = conn.get(id); if (x && x.c.open) x.c.send(busta(++n, tipo, dati)); };
    st.inviaTutti = (tipo, datiPer) => { for (const [id, x] of conn) if (x.c.open) x.c.send(busta(++n, tipo, typeof datiPer === 'function' ? datiPer(x.info) : datiPer)); };
    st.chiudi = () => { chiusa = true; document.removeEventListener('visibilitychange', sveglia); try { peer && peer.destroy(); } catch (e) {} try { ws && ws.close(); } catch (e) {} conn.clear(); stato('chiusa'); };
    return st;
  }

  // ---------- Ospite (telefono del giocatore) ----------
  function entra(codice, ciao, f = {}) {
    codice = pulisci(codice);
    let peer = null, c = null, n = 0, chiusa = false, tentativi = 0, timer = 0, rws = null, usaServer = false;
    const st = { codice, stato: 'collegamento' };
    const stato = s => { st.stato = s; f.stato && f.stato(s, st); };
    // messaggi dal master, da qualunque strada arrivino
    function ricevi(canale, m) {
      if (c !== canale || !m || m.v !== 1) return;
      if (m.tipo === 'benvenuto') { if (st.stato !== 'dentro') log('telefono: dentro la stanza (' + (canale.viaServer ? 'server' : 'diretto') + ')'); st.via = canale.viaServer ? 'server' : 'diretto'; if (st.stato !== 'dentro') stato('dentro'); return; }
      f.messaggio && f.messaggio(m, st);
    }
    // strada di riserva: se il diretto non parte si entra dal relay (e ci si resta finché si è nella stanza)
    function viaRelay() {
      const url = relayUrl(); if (!url || chiusa || typeof WebSocket === 'undefined') return false;
      if (rws) return true;
      const rid = Math.random().toString(36).slice(2, 10);
      log('telefono: mi collego al server di riserva');
      let w; try { w = rws = new WebSocket(`${url}/stanza/${codice}?ruolo=ospite&id=${rid}`); } catch (e) { log('telefono: server di riserva, errore ' + e.message); rws = null; return false; }
      w.onerror = () => log('telefono: server di riserva, errore di rete');
      let ultimo = Date.now(), batti = 0;
      const finto = { open: false, viaServer: true, send: m => { if (w.readyState === 1) w.send(JSON.stringify({ m })); }, close: () => { try { w.close(); } catch (e) {} } };
      // aperto il server, si entra da lì anche se il diretto è ancora in prova: vince chi arriva prima
      w.onopen = () => { if (chiusa) return; log('telefono: server di riserva collegato'); finto.open = true; if (c && c.open) { log('telefono: diretto già aperto, chiudo il server'); w.close(); return; } usaServer = true; c = finto; tentativi = 0; finto.send(busta(++n, 'ciao', ciao()));
        ultimo = Date.now(); batti = setInterval(() => { if (w.readyState !== 1) return; if (Date.now() - ultimo > 70000) { log('telefono: server di riserva muto, mi ricollego'); try { w.close(); } catch (e) {} return; } try { w.send('p'); } catch (e) {} }, 25000); };
      w.onmessage = e => { ultimo = Date.now(); let x; try { x = JSON.parse(e.data); } catch (er) { return; }
        // il master si è ricollegato al server: non sa più chi c'è, quindi ci si ripresenta
        if (x.rientra) { if (c === finto) { log('telefono: il master è tornato sul server, mi ripresento'); finto.send(busta(++n, 'ciao', ciao())); } return; } if (x.assente) { log('telefono: il server dice che il master non c’è'); usaServer = false; if (!(c && c.open && c !== finto)) stato('assente'); return; } ricevi(finto, x.m); };
      w.onclose = e => { log(`telefono: server di riserva chiuso (${e.code}${e.reason ? ' ' + e.reason : ''})`); clearInterval(batti); finto.open = false; if (e.code === 1006) tentativi = 0; if (rws === w) rws = null; if (c === finto) { c = null; if (!chiusa) { stato('rete'); riprova(); } } else if (!chiusa && !(c && c.open)) riprova(); };
      return true;
    }
    function avvia() {
      if (usaServer && viaRelay()) return;
      viaRelay(); // il server di riserva parte insieme al diretto, non dopo che questo è fallito
      if (!peer || peer.destroyed) {
        log(`telefono: entro nella stanza ${codice}`);
        peer = new Peer(opzioniPeer());
        const pp = peer, senzaServer = setTimeout(() => { if (peer === pp && !pp.open && !chiusa) { st.diagnosi = 'il server dei codici non risponde'; if (!viaRelay()) stato('diretto'); } }, 15000);
        peer.on('open', () => { clearTimeout(senzaServer); log('telefono: collegato al server dei codici'); collega(); });
        peer.on('error', e => {
          log('telefono: errore ' + e.type);
          f.errore && f.errore(e);
          if (e.type === 'peer-unavailable') { if (viaRelay()) return; stato('assente'); riprova(); return; } // il master può essere solo sul relay
          if (!(c && c.open)) riprova(); // col canale aperto, un errore del server di presentazione non conta
        });
        peer.on('disconnected', () => { if (!(c && c.open)) riprova(); else setTimeout(() => { try { if (!chiusa && peer.disconnected && !peer.destroyed) peer.reconnect(); } catch (x) {} }, 3000); });
      } else if (peer.disconnected) { try { peer.reconnect(); } catch (x) { peer.destroy(); avvia(); return; } if (!(c && c.open)) collega(); } else collega();
    }
    function collega() {
      if (chiusa || (c && c.open)) return; // già dentro: niente seconda connessione (prima faceva un giro di riconnessioni)
      try { c && c.close(); } catch (x) {}
      log('telefono: provo il collegamento diretto');
      const cc = c = peer.connect(PREFISSO + codice, { reliable: true }); seguiIce(cc, 'telefono');
      // il master c'è (altrimenti arriva peer-unavailable) ma il canale diretto può non aprirsi mai, senza errori:
      // dopo 15 s si chiude, si dice perché e si riprova (prima restava "Collegamento…" per sempre)
      const attesa = setTimeout(() => { if (c !== cc || cc.open || chiusa) return; st.diagnosi = diagnosi(cc); log('telefono: diretto non aperto (' + st.diagnosi + ')'); c = null; try { cc.close(); } catch (x) {} if (viaRelay()) return; stato('diretto'); riprova(); }, relayUrl() ? 8000 : 15000);
      cc.on('open', () => { clearTimeout(attesa); log('telefono: canale diretto aperto'); if (c !== cc) return; tentativi = 0; st.diagnosi = ''; cc.send(busta(++n, 'ciao', ciao())); });
      cc.on('error', e => { f.errore && f.errore(e); });
      cc.on('data', m => ricevi(cc, m));
      // solo la connessione attuale conta: la chiusura di una vecchia non fa ripartire niente
      cc.on('close', () => { if (c !== cc || chiusa) return; c = null; stato('rete'); riprova(); });
    }
    function riprova() { if (chiusa) return; clearTimeout(timer); timer = setTimeout(avvia, Math.min(15000, 2000 * ++tentativi)); }
    avvia();
    const sveglia = () => { if (document.visibilityState !== 'visible' || chiusa || (c && c.open)) return; log('telefono: app di nuovo in primo piano, mi ricollego'); clearTimeout(timer); tentativi = 0; avvia(); };
    document.addEventListener('visibilitychange', sveglia);
    st.invia = (tipo, dati) => { if (c && c.open) { c.send(busta(++n, tipo, dati)); return true; } return false; };
    st.esci = () => { chiusa = true; document.removeEventListener('visibilitychange', sveglia); clearTimeout(timer); try { c && c.close(); rws && rws.close(); peer && peer.destroy(); } catch (e) {} stato('fuori'); };
    return st;
  }

  window.Stanza = { apri, entra, nuovoCodice, pulisci, log, registro: testoRegistro, svuotaRegistro: () => { registro = []; try { localStorage.removeItem(REG); } catch (e) {} } };
})();
