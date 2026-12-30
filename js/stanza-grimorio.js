/* Stanza dei giocatori nel Grimorio del Master.
   Il Grimorio apre la stanza con un codice di 4 lettere; i giocatori entrano dalla Pergamena.
   - Quando un giocatore entra, la Pergamena manda la sua scheda: il Grimorio la mette (o la aggiorna) nel Party.
   - "Avvia la partita" porta i personaggi della stanza nel Combattimento (l'iniziativa la tira il master).
   - Ogni telefono riceve la mappa sintetica della sessione (la griglia del Grimorio, ostacoli e creature;
     gli invisibili no) e la riceve di nuovo a ogni cambiamento.
   - Le mosse del giocatore spostano solo il suo personaggio; in combattimento solo nel suo turno.
   Usa js/stanza.js (identico in Atelier e Pergamena) e PeerJS. Si aggancia al Grimorio senza cambiarne il codice:
   avvolge r() (ridisegno), vPcs() e vCombat() (la scheda della stanza in cima). */
(function () {
  if (!window.Stanza) return;
  const CHIAVE = 'grimorio.stanza';
  let stanza = null, timer = 0, msg = '';
  const ultimi = new Map(); // id telefono → ultimo tavolo mandato (JSON), per non rimandare cose uguali
  const norm = s => String(s || '').toLowerCase().trim();
  // l'Atelier entra nella stanza come un ospite speciale (ruolo 'atelier'): non è un giocatore
  const tutti = () => stanza ? stanza.giocatori() : [];
  const giocatori = () => tutti().filter(g => g.ruolo !== 'atelier');
  const atelier = () => tutti().find(g => g.ruolo === 'atelier') || null;
  const daAtelier = new Map(); // id telefono → ultima mappa calcolata dall'Atelier per quel giocatore
  let MAPPA_ATL = null;         // la mappa intera dall'Atelier, per il master
  const pcDi = g => S.pcs.find(p => p.tel === g.id) || null;
  const invisibile = c => (c.c || []).some(x => (x.n || x) === 'Invisibile');
  // lo scontro per i telefoni lo accende il master (Inizia lo scontro, o Turno successivo) e lo spegne Fine scontro:
  // non basta che qualcuno abbia l'iniziativa, se no la stanza partiva già in combattimento e non si chiudeva più
  const inCombattimento = () => !!S.scontro && S.cs.some(c => c.i != null);
  // versione minima della Pergamena che riceve danni, cure, condizioni e la scheda Scontro
  const PERG_MIN = '0.2.3';
  const vecchia = v => { const a = String(v || '0').split('.').map(Number), b = PERG_MIN.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) < b[i]; } return false; };

  // ---------- Scheda dal telefono → Party ----------
  function riceviScheda(g, dati) {
    if (!dati || !dati.n) return;
    // il personaggio di questo telefono è quello della scheda che arriva (dati.id = id della scheda sulla Pergamena):
    // se il giocatore crea o sceglie un altro personaggio, quello di prima resta nel party ma si stacca dal telefono,
    // invece di essere sovrascritto (prima "Nuovo personaggio" prendeva il posto del personaggio già in gioco)
    const pg = dati.id || null;
    let p = S.pcs.find(x => x.tel === g.id && pg && x.pgid === pg)
      || S.pcs.find(x => x.tel === g.id && !x.pgid && norm(x.n) === norm(dati.n))
      || S.pcs.find(x => !x.demo && !x.tel && (pg && x.pgid ? x.pgid === pg : norm(x.n) === norm(dati.n)));
    const lasciati = S.pcs.filter(x => x !== p && x.tel === g.id);
    lasciati.forEach(x => { delete x.tel; delete x.attesa; delete x.attesaT; });
    if (lasciati.length) msg = `${(g.nome || 'Un giocatore')} ha cambiato personaggio: ${lasciati.map(x => x.n).join(', ')} resta nel party senza telefono.`;
    const prima = p ? JSON.stringify(p) + JSON.stringify(S.cs.filter(c => c.pid === p.id)) : '';
    const copia = JSON.parse(JSON.stringify(dati)); delete copia.id; delete copia.demo; delete copia.formato; delete copia.versione; delete copia.aggiornato; delete copia._visto;
    if (p) Object.assign(p, copia, { tel: g.id, daTelefono: true }, pg ? { pgid: pg } : {});
    else { p = Object.assign({ id: uid() }, copia, { tel: g.id, daTelefono: true }, pg ? { pgid: pg } : {}); if (!Array.isArray(p.ab)) p.ab = []; S.pcs.push(p); msg = p.n + ' è entrato nel party.'; }
    p.ab = (p.ab || []).map(a => a.id ? a : Object.assign({ id: uid() }, a));
    // a partita già avviata, chi entra dopo (o cambia personaggio) va subito sulla scena: niente secondo "Avvia la partita"
    if (S.stanzaAvviata && !S.cs.some(c => c.pid === p.id) && typeof addRaw === 'function') { addRaw({ pid: p.id, n: p.n, i: null, hp: +p.hp || 1, ac: +p.ac || 10, k: 'pc' }); msg = p.n + ' è entrato nella partita: tira la sua iniziativa quando serve.'; }
    // se è già in combattimento, nome, PF massimi e CA seguono la scheda
    S.cs.filter(c => c.pid === p.id).forEach(c => { c.n = p.n; c.ac = +p.ac || c.ac; });
    // il telefono ha applicato l'ultimo danno/cura/condizione mandato: da ora PF e condizioni seguono la scheda
    if (p.attesa && dati._visto === p.attesa) { delete p.attesa; delete p.attesaT; }
    allinea();
    if (!lasciati.length && JSON.stringify(p) + JSON.stringify(S.cs.filter(c => c.pid === p.id)) === prima) return; // niente di nuovo
    save(); ridisegna();
  }
  // ridisegna il Grimorio solo se il master non sta scrivendo; altrimenti aggiorna solo la scheda della stanza
  function scrivendo() { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
  function ridisegna() { if (scrivendo()) { aggiornaScheda(); document.activeElement.addEventListener('blur', () => setTimeout(ridisegna, 300), { once: true }); return; } const y = scrollY; r(); scrollTo(0, y); }
  function aggiornaScheda() { document.querySelectorAll('.stz').forEach(e => { e.outerHTML = vStanza(); }); }

  // ---------- Il master AGGIUNGE soltanto (oggetti e note); la scheda resta del giocatore ----------
  function dai(id, tipo) {
    const p = S.pcs.find(x => x.id === id), e = $((tipo === 'oggetto' ? 'stz-o-' : 'stz-n-') + id); if (!p || !e) return;
    const testo = e.value.trim(); if (!testo) { e.focus(); return; }
    const m = { id: uid(), tipo, testo };
    if (giocatori().some(g => g.id === p.tel)) { stanza.invia(p.tel, 'aggiunta', m); msg = (tipo === 'oggetto' ? 'Oggetto dato a ' : 'Nota mandata a ') + p.n + '.'; }
    else { (p.coda = p.coda || []).push(m); msg = p.n + ' non è nella stanza: lo riceverà appena rientra.'; }
    e.value = ''; save(); const y = scrollY; r(); scrollTo(0, y);
  }
  function svuotaCoda(g) { const p = pcDi(g); if (!p || !p.coda || !p.coda.length) return; p.coda.forEach(m => { const t = m._tipo || 'aggiunta', d = Object.assign({}, m); delete d._tipo; stanza.invia(g.id, t, d); }); p.coda = []; save(); }

  // ---------- Scontro: PF e condizioni dei personaggi che giocano dal telefono ----------
  // Il master segna danni, cure e condizioni nella scheda Scontro come sempre: arrivano al telefono,
  // che li applica alla scheda del giocatore (PF temporanei compresi). La scheda del telefono resta la
  // verità: quando torna, PF, PF massimi e condizioni del combattente la seguono (allinea).
  function mandaScontro(p, d) {
    const m = Object.assign({ id: uid() }, d);
    p.attesa = m.id; p.attesaT = Date.now();
    if (giocatori().some(g => g.id === p.tel)) stanza.invia(p.tel, 'scontro', m);
    else (p.coda = p.coda || []).push(Object.assign({ _tipo: 'scontro' }, m));
  }
  function allinea() {
    S.cs.forEach(c => {
      const p = c.pid && S.pcs.find(q => q.id === c.pid);
      if (!p || !p.tel || !p.stato || typeof p.stato.pf !== 'number') return;
      // in attesa che il telefono confermi (al massimo 20 secondi, poi vince di nuovo la scheda)
      if (p.attesa && Date.now() - (p.attesaT || 0) < 20000) return;
      c.max = Math.max(1, +p.hp || c.max); c.hp = Math.max(0, Math.min(c.max, p.stato.pf));
      if (Array.isArray(p.stato.cond)) c.c = p.stato.cond.slice();
    });
  }
  const pgTel = c => { const p = c && c.pid && S.pcs.find(q => q.id === c.pid); return p && p.tel ? p : null; };
  if (typeof hp === 'function') {
    const hp0 = hp;
    hp = function (id, segno) {
      const c = S.cs.find(x => x.id === id), p = pgTel(c), e = $('a-' + id), v = Math.abs(+(e && e.value)) || 0;
      if (p && v) mandaScontro(p, { pf: segno < 0 ? -v : v });
      return hp0.apply(this, arguments);
    };
  }
  if (typeof cond === 'function') {
    const cond0 = cond;
    cond = function (id, k) {
      const c = S.cs.find(x => x.id === id), p = pgTel(c), aveva = c && c.c.includes(k);
      if (p) mandaScontro(p, { cond: k, on: !aveva });
      return cond0.apply(this, arguments);
    };
  }
  function togli(id) {
    const p = S.pcs.find(x => x.id === id); if (!p || !confirm('Togliere ' + p.n + ' dal party? Sul telefono la scheda resta.')) return;
    S.pcs = S.pcs.filter(x => x !== p); S.cs = S.cs.filter(c => c.pid !== id); save(); r();
  }
  window.stanzaDai = dai; window.stanzaTogli = togli;
  function riquadroAggiunte(p) {
    const n = (p.coda || []).length;
    return `<div class="stzadd"><div class="sub">Scheda dal telefono di chi gioca ${esc(p.n)}: la vedi ma non la modifichi. Puoi solo aggiungere.</div>
<div class="row"><input id="stz-o-${p.id}" placeholder="Oggetto, es. Pozione di cura"><button onclick="stanzaDai('${p.id}','oggetto')">Dai l’oggetto</button></div>
<div class="row"><input id="stz-n-${p.id}" placeholder="Nota per il giocatore"><button onclick="stanzaDai('${p.id}','nota')">Manda la nota</button></div>
${n ? `<div class="sub">${n} in attesa: arriveranno quando rientra nella stanza.</div>` : ''}<div class="row"><button onclick="stanzaTogli('${p.id}')">Togli dal party</button></div></div>`;
  }
  // dopo ogni ridisegno del Party: le schede che vengono da un telefono diventano di sola lettura
  function blocca() {
    if (tab !== 'pcs') return;
    const art = [...document.querySelectorAll('#main article.card.pc')];
    S.pcs.forEach((p, i) => {
      const a = art[i]; if (!p.tel || !a) return; const d = a.querySelector('details'); if (!d) return;
      a.classList.add('stz-pg');
      d.querySelectorAll('input,textarea,select,button').forEach(x => { x.disabled = true; x.tabIndex = -1; });
      const s = d.querySelector('summary'); if (s) s.insertAdjacentHTML('afterend', riquadroAggiunte(p));
    });
  }

  // ---------- Avvio della partita ----------
  function avviaPartita() {
    let n = 0; S.stanzaAvviata = true;
    giocatori().forEach(g => { const p = pcDi(g); if (p && !S.cs.some(c => c.pid === p.id)) { addRaw({ pid: p.id, n: p.n, i: null, hp: +p.hp || 1, ac: +p.ac || 10, k: 'pc' }); n++; } });
    allinea(); // PF attuali dalla scheda del telefono, non i massimi
    msg = (n ? `Partita avviata: ${n} ${n === 1 ? 'personaggio aggiunto' : 'personaggi aggiunti'}.` : 'Partita avviata: i personaggi erano già sulla scena.') + ' Fuori combattimento: per lo scontro tira l’iniziativa e tocca Inizia lo scontro.';
    if (!S.map) msg += ' Crea la mappa: i giocatori la vedranno sul telefono.';
    setTab('combat'); manda(true);
  }

  // ---------- Mappa sintetica per un giocatore ----------
  function tavoloPer(g) {
    const m = S.map; if (!m) return null;
    const p = pcDi(g), mia = p && S.cs.find(c => c.pid === p.id);
    const caselle = Array.from({ length: m.w * m.h }, (_, i) => (m.ob || []).includes((i % m.w) + ',' + Math.floor(i / m.w)) ? 3 : 0).join('');
    const pedine = S.cs.filter(c => c.x != null && (c === mia || !invisibile(c)))
      .map(c => ({ id: c.id, nome: c.n, tipo: c.k === 'pc' ? 'giocatore' : 'creatura', x: c.x, y: c.y, taglia: 1, ko: c.hp <= 0 ? 1 : 0 }));
    const turno = inCombattimento() && S.cs[S.turn] ? S.cs[S.turn].id : null;
    // il proprio combattente: iniziativa, effetti e concentrazione, per la scheda Scontro sul telefono
    const mio = mia ? { i: mia.i, ac: mia.ac, fx: mia.fx || [], conc: mia.conc || null, cq: mia.cq || null } : null;
    return { formato: 'tavolo', versione: 1, nome: 'Grimorio · round ' + (S.round || 1), round: S.round || 1, w: m.w, h: m.h, metri: 1.5, caselle, muri: [], aperture: [], ostacoli: [], pedine, tua: mia ? mia.id : null, mio, turno, combattimento: inCombattimento() };
  }
  // la mappa dell'Atelier per un giocatore, con turno, scontro e il suo combattente dal Grimorio
  function conScontro(t, g) {
    const p = pcDi(g), mia = p && S.cs.find(c => c.pid === p.id), cur = S.cs[S.turn], sc = inCombattimento();
    const turno = sc && cur ? (mia && cur === mia ? t.tua : 'altro') : null;
    const mio = mia ? { i: mia.i, ac: mia.ac, fx: mia.fx || [], conc: mia.conc || null, cq: mia.cq || null } : null;
    return Object.assign({}, t, { nome: 'Atelier · ' + (t.nome || 'mappa') + (sc ? ' · round ' + (S.round || 1) : ''), round: S.round || 1, combattimento: sc, turno, mio });
  }
  // ---------- Combattenti del Grimorio ↔ pedine dell'Atelier ----------
  // ogni combattente ricorda la sua pedina (c.atl): gli eroi per nome del personaggio, le creature per nome
  // ("Goblin 2" va bene con una pedina "Goblin" ancora libera). Le creature dell'Atelier che non sono ancora
  // nello scontro entrano con un tocco (portaCreature): statistiche dal bestiario se il nome c'è.
  const senzaNumero = s => norm(s).replace(/\s+\d+$/, '');
  function lega() {
    const M = MAPPA_ATL; if (!M) return false;
    const ped = M.pedine || [], usate = new Set(), prima = JSON.stringify(S.cs.map(c => c.atl || ''));
    S.cs.forEach(c => { if (c.atl && ped.some(d => d.id === c.atl)) usate.add(c.atl); else delete c.atl; });
    S.cs.forEach(c => {
      if (c.atl) return;
      const p = c.pid && S.pcs.find(q => q.id === c.pid), nome = p ? p.n : c.n;
      const d = ped.find(d => !usate.has(d.id) && (d.tipo === 'giocatore') === (c.k === 'pc') && norm(d.nome) === norm(nome))
        || (c.k !== 'pc' && ped.find(d => !usate.has(d.id) && d.tipo !== 'giocatore' && senzaNumero(d.nome) === senzaNumero(nome)));
      if (d) { c.atl = d.id; usate.add(d.id); }
    });
    return JSON.stringify(S.cs.map(c => c.atl || '')) !== prima;
  }
  function trovaMostro(nome) {
    const n = senzaNumero(nome);
    return (S.lib || []).find(m => norm(m.n) === n) || (typeof MON !== 'undefined' ? MON.find(m => norm(m.n) === n) : null);
  }
  function portaCreature() {
    const M = MAPPA_ATL; if (!M) return 0; lega();
    const usate = new Set(S.cs.map(c => c.atl).filter(Boolean)); let n = 0;
    (M.pedine || []).filter(d => d.tipo !== 'giocatore' && !usate.has(d.id)).forEach(d => {
      const m = trovaMostro(d.nome), mon = m && typeof nmz === 'function' && typeof clone === 'function' ? nmz(clone(m)) : null;
      if (mon) { delete mon.id; delete mon.key; if (mon.su) mon.su = mon.su.map(() => 0); (mon.ab || []).forEach(a => a.u = 0); }
      addRaw(Object.assign({ n: d.nome || 'Creatura', i: null, hp: +(m && m.hp) || 10, ac: +(m && m.ac) || 10, k: 'mn', atl: d.id }, m && m.note ? { note: m.note } : {}, mon ? { mon } : {}));
      n++;
    });
    msg = n ? `${n} ${n === 1 ? 'creatura dell’Atelier entrata' : 'creature dell’Atelier entrate'} nello scontro: tira l’iniziativa.` : 'Tutte le creature dell’Atelier sono già nello scontro.';
    save(); r(); return n;
  }
  let ultimoStato = '';
  function statoAdAtelier() {
    if (!atelier()) return;
    const cur = S.cs[S.turn], d = { combattimento: inCombattimento(), turno: inCombattimento() && cur ? cur.atl || null : null, ko: S.cs.filter(c => c.atl && c.k !== 'pc' && c.hp <= 0).map(c => c.atl) };
    const j = JSON.stringify(d); if (j === ultimoStato) return; ultimoStato = j; mandaAtelier('scontro-stato', d);
  }
  function mandaAtelier(tipo, dati) { const a = atelier(); if (a && stanza) stanza.invia(a.id, tipo, dati); }
  function giocatoriAdAtelier() { mandaAtelier('giocatori', { lista: giocatori().map(g => { const p = pcDi(g); return { id: g.id, nome: g.nome, pg: p ? p.n : (g.pg || g.nome) }; }) }); }
  function manda(subito) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!stanza) return;
      const atl = !!atelier(); if (atl) { if (lega()) save(); statoAdAtelier(); }
      giocatori().forEach(g => { const t = atl ? (daAtelier.has(g.id) ? conScontro(daAtelier.get(g.id), g) : null) : tavoloPer(g); if (!t) return; const j = JSON.stringify(t); if (ultimi.get(g.id) === j) return; ultimi.set(g.id, j); stanza.invia(g.id, 'tavolo', t); });
    }, subito ? 0 : 150);
  }

  // ---------- Mossa dal telefono ----------
  function muovi(g, d) {
    if (atelier()) {
      const p = pcDi(g), c = p && S.cs.find(x => x.pid === p.id);
      if (inCombattimento() && S.cs[S.turn] !== c) { ultimi.delete(g.id); manda(true); return; } // non è il suo turno
      mandaAtelier('da', { g: { id: g.id, nome: g.nome, pg: p ? p.n : g.pg }, tipo: 'muovi', dati: d }); return;
    }
    const p = pcDi(g), c = p && S.cs.find(x => x.pid === p.id && x.id === d.id), m = S.map;
    const ok = c && m && Number.isInteger(+d.x) && Number.isInteger(+d.y) && d.x >= 0 && d.y >= 0 && d.x < m.w && d.y < m.h
      && !(m.ob || []).includes(d.x + ',' + d.y) && !S.cs.some(o => o !== c && o.x === +d.x && o.y === +d.y)
      && !(inCombattimento() && S.cs[S.turn] !== c); // in combattimento si muove solo nel suo turno
    if (ok) { c.x = +d.x; c.y = +d.y; save(); ridisegna(); }
    else { ultimi.delete(g.id); manda(true); } // rifiuto: il telefono torna alla posizione vera
  }

  // ---------- Azione di un giocatore su un'altra pedina (cura a un compagno, danno a una creatura) ----------
  // passa dal Grimorio come se la segnasse il master: se il bersaglio gioca da un altro telefono, gli arriva da solo
  function azione(g, d) {
    const p = pcDi(g), c = d && S.cs.find(x => x.id === d.id), v = Math.abs(Math.floor(+d.pf || 0));
    if (!p || !c || !v || v > 999) return;
    const e = $('a-' + c.id), prima = e && e.value;
    if (e) e.value = v; else { const t = document.createElement('input'); t.id = 'a-' + c.id; t.value = v; t.hidden = true; document.body.appendChild(t); setTimeout(() => t.remove(), 0); }
    hp(c.id, d.pf < 0 ? -1 : 1);
    const e2 = $('a-' + c.id); if (e2 && prima != null) e2.value = prima;
    msg = `${p.n}: ${d.pf < 0 ? v + ' danni a ' : v + ' PF curati a '}${c.n}${d.nota ? ' (' + String(d.nota).slice(0, 60) + ')' : ''}.`;
    aggiornaScheda();
  }

  // ---------- Inizio e fine dello scontro per i telefoni ----------
  function inizia() { S.scontro = true; msg = 'Scontro iniziato: i giocatori vedono la loro scheda Scontro sotto la mappa.'; save(); r(); manda(true); }
  if (typeof endFight === 'function') {
    const ef0 = endFight;
    endFight = function () {
      // con la stanza aperta i personaggi restano sulla mappa: fuori combattimento si muovono liberi
      const pos = stanza ? S.cs.filter(c => c.k === 'pc' && c.x != null).map(c => [c, c.x, c.y]) : [];
      S.scontro = false; const x = ef0.apply(this, arguments);
      if (pos.length) { pos.forEach(([c, X, Y]) => { c.x = X; c.y = Y; }); save(); r(); }
      if (stanza) { msg = 'Scontro finito: movimento libero.'; manda(true); }
      return x;
    };
  }
  if (typeof nxt === 'function') { const n0 = nxt; nxt = function () { if (!S.scontro && S.cs.some(c => c.i != null)) S.scontro = true; return n0.apply(this, arguments); }; }
  window.stanzaInizia = inizia;

  // ---------- Apri / chiudi ----------
  function apri(codice) {
    if (stanza) return;
    if (Stanza.log) Stanza.log('Grimorio ' + (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?'));
    stanza = Stanza.apri(codice, {
      stato: () => aggiornaScheda(),
      codiceOccupato: c => { localStorage.setItem(CHIAVE, c); r(); },
      bussa: () => { msg = 'Un telefono sta entrando…'; aggiornaScheda(); },
      bloccato: d => { msg = `Un telefono ha provato a entrare ma il collegamento diretto non parte (${d}): entra dal server di riserva. Se non arriva, tocca Registro e manda il testo.`; aggiornaScheda(); },
      entra: g => {
        if (g.ruolo === 'atelier') { msg = 'L’Atelier è collegato: la mappa della partita è la sua.'; ultimoStato = ''; giocatoriAdAtelier(); if (S.partita && S.partita.id) mandaAtelier('partita-salva', { id: S.partita.id, nome: S.partita.nome }); mandaAtelier('chiedi', {}); ridisegna(); return; }
        msg = (g.pg || g.nome || 'Un giocatore') + ' è nella stanza.'; ultimi.delete(g.id); svuotaCoda(g); aggiornaScheda(); giocatoriAdAtelier(); manda(true);
      },
      esce: g => {
        if (g.ruolo === 'atelier') { msg = 'L’Atelier si è scollegato: torna la mappa del Grimorio.'; MAPPA_ATL = null; daAtelier.clear(); ultimi.clear(); ridisegna(); manda(true); return; }
        msg = (g.pg || g.nome || 'Un giocatore') + ' è uscito dalla stanza.'; ultimi.delete(g.id); daAtelier.delete(g.id); aggiornaScheda(); giocatoriAdAtelier();
      },
      messaggio: (mm, g) => {
        if (g.ruolo === 'atelier') {
          const d = mm.dati || {};
          if (mm.tipo === 'per' && d.a && d.tipo === 'tavolo' && d.dati) { daAtelier.set(d.a, d.dati); manda(); }
          else if (mm.tipo === 'per' && d.a) stanza.invia(d.a, d.tipo, d.dati);
          else if (mm.tipo === 'completo' && d.formato === 'tavolo') { MAPPA_ATL = d; if (lega()) save(); statoAdAtelier(); if (window.TavolaAtelier) TavolaAtelier.aggiorna(d); }
          return;
        }
        if (mm.tipo === 'scheda') { const prima = pcDi(g), nome = prima && prima.n; riceviScheda(g, mm.dati); const ora = pcDi(g); if (ora && (ora !== prima || ora.n !== nome)) giocatoriAdAtelier(); }
        else if (mm.tipo === 'muovi' && mm.dati) muovi(g, mm.dati);
        else if (mm.tipo === 'azione' && mm.dati) azione(g, mm.dati);
        else if (mm.tipo === 'passa-gruppo' && atelier()) { const p = pcDi(g); mandaAtelier('da', { g: { id: g.id, nome: g.nome, pg: p ? p.n : g.pg }, tipo: 'passa-gruppo' }); } // gruppo diviso a giro: decide l'Atelier
      }
    });
    localStorage.setItem(CHIAVE, stanza.codice); r();
  }
  // Le schede arrivate dai telefoni sono solo copie: le originali restano sulle Pergamene. Chiudendo la stanza (o
  // aprendone una nuova, anche dopo una chiusura brusca dell'app) il Grimorio le toglie, con i loro combattenti,
  // e a ogni accesso le riceve di nuovo. I personaggi creati a mano dal master restano.
  function pulisci() {
    const via = new Set(S.pcs.filter(p => p.daTelefono || p.tel || p.pgid).map(p => p.id)); if (!via.size) return 0;
    S.pcs = S.pcs.filter(p => !via.has(p.id));
    const cur = S.cs[S.turn] && S.cs[S.turn].id;
    S.cs = S.cs.filter(c => !(c.pid && via.has(c.pid)));
    const ix = S.cs.findIndex(c => c.id === cur); S.turn = ix < 0 ? 0 : ix;
    save(); return via.size;
  }
  function chiudi() { if (stanza) stanza.chiudi(); stanza = null; delete S.stanzaAvviata; ultimi.clear(); localStorage.removeItem(CHIAVE); const n = pulisci(); msg = n ? `Stanza chiusa: tolte ${n === 1 ? 'la scheda arrivata' : n + ' schede arrivate'} dai telefoni.` : ''; r(); }
  // aprendo la stanza a mano si parte fuori combattimento (riaprendola dopo un ricaricamento no: lo scontro continua)
  window.stanzaApri = () => { S.scontro = false; pulisci(); delete S.stanzaAvviata; save(); apri(); };
  // per la mappa dell'Atelier nel Grimorio (js/tavola-atelier.js): il master muove pedine e apre o chiude porte
  window.StanzaAtelier = { mappa: () => MAPPA_ATL, collegato: () => !!atelier(), portaCreature, manda: (t, d) => mandaAtelier(t, d),
    combattente: id => S.cs.find(c => c.atl === id) || null,
    turno: () => { const c = S.cs[S.turn]; return inCombattimento() && c ? c.atl || null : null; }, muovi: (id, x, y) => mandaAtelier('muovi-master', { id, x, y }), porta: (id, aperta) => mandaAtelier('porta', { id, aperta }) }; window.stanzaChiudi = chiudi; window.stanzaAvvia = avviaPartita;

  // ---------- Scheda "Stanza dei giocatori" ----------
  const STATI = { apertura: 'apertura…', aperta: 'aperta', rete: 'rete assente, riprovo…', chiusa: 'chiusa' };
  function vStanza() {
    if (!stanza) return `<section class="card stz"><div class="stzt"><h2>Stanza dei giocatori</h2><button class="pri" onclick="stanzaApri()">Apri la stanza</button></div><div class="sub">I giocatori entrano dalla Pergamena con un codice: la loro scheda arriva nel Party e vedono la mappa sul telefono.</div></section>`;
    const G = giocatori();
    return `<section class="card stz"><div class="stzt"><h2>Stanza <b class="stzc">${esc(stanza.codice)}</b></h2><span><button onclick="stanzaRegistro()">Registro</button> <button onclick="stanzaChiudi()">Chiudi</button></span></div>
<div class="sub">${esc(STATI[stanza.stato] || stanza.stato)}${atelier() ? ' · <b>Atelier collegato</b>' : ' · l’Atelier entra con lo stesso codice (In gioco → Entra nel Grimorio)'} · ${G.length ? G.length + (G.length === 1 ? ' giocatore' : ' giocatori') : 'nessun giocatore: scrivete il codice nella Pergamena, scheda Tavolo'}</div>
${G.length ? `<div class="stzg">${G.map(g => { const p = pcDi(g); return `<span class="chip ${vecchia(g.versione) ? 'stzv' : ''}">${esc(p ? p.n : (g.pg || g.nome || 'Giocatore'))}${p ? ' · nel party' : ' · scheda in arrivo'}${vecchia(g.versione) ? ' · ⚠ Pergamena ' + esc(g.versione || 'vecchia') : ''}</span>`; }).join('')}</div>
${G.some(g => vecchia(g.versione)) ? `<div class="sub stzm">⚠ Chi ha la Pergamena più vecchia della ${PERG_MIN} non riceve danni, cure e condizioni: aggiorni l’app (Impostazioni → versione, oppure scarichi l’APK nuovo).</div>` : ''}
<div class="row"><button onclick="stanzaAvvia()">Avvia la partita</button>${inCombattimento() ? '<button class="dmg" onclick="endFight()">Termina lo scontro</button>' : '<button class="pri" onclick="stanzaInizia()">Inizia lo scontro</button>'}</div>
<div class="sub">${inCombattimento() ? 'In combattimento: i giocatori si muovono solo nel loro turno.' : 'Fuori combattimento: i giocatori si muovono liberi.'}</div>` : ''}
${msg ? `<div class="sub stzm">${esc(msg)}</div>` : ''}</section>`;
  }
  // Registro del collegamento (js/stanza.js) in una finestra sopra l'app: si copia o si condivide
  window.stanzaRegistro = () => {
    const vecchio = document.getElementById('stzreg'); if (vecchio) vecchio.remove();
    const t = Stanza.registro ? Stanza.registro() : '';
    const d = document.createElement('div'); d.id = 'stzreg'; d.className = 'stzreg';
    d.innerHTML = `<div class="card"><h2>Registro del collegamento</h2><div class="sub">Solo eventi tecnici, niente schede: mandalo a chi ti aiuta.</div><textarea readonly>${esc(t)}</textarea><div class="sub" id="stzregm"></div><div class="row"><button class="pri" id="stzregc">Condividi</button><button id="stzregk">Copia</button><button id="stzregs">Svuota</button><button id="stzregx">Chiudi</button></div></div>`;
    document.body.appendChild(d);
    const m = x => { document.getElementById('stzregm').textContent = x; };
    const copia = async () => { try { await navigator.clipboard.writeText(Stanza.registro()); m('Registro copiato.'); } catch (e) { const a = d.querySelector('textarea'); a.focus(); a.select(); m('Tieni premuto il testo e copialo.'); } };
    d.querySelector('#stzregk').onclick = copia;
    d.querySelector('#stzregc').onclick = async () => { if (navigator.share) { try { await navigator.share({ title: 'Registro stanza Grimorio', text: Stanza.registro() }); return; } catch (e) { if (e && e.name === 'AbortError') return; } } copia(); };
    d.querySelector('#stzregs').onclick = () => { Stanza.svuotaRegistro(); d.remove(); };
    d.querySelector('#stzregx').onclick = () => d.remove();
  };
  const st = document.createElement('style');
  st.textContent = '.stzreg{position:fixed;inset:0;z-index:9999;background:#000a;display:flex;align-items:center;justify-content:center;padding:12px}.stzreg .card{max-width:640px;width:100%;max-height:90vh;overflow:auto}.stzreg textarea{width:100%;min-height:260px;font-size:12px;box-sizing:border-box}.stz .stzt{display:flex;align-items:center;justify-content:space-between;gap:8px}.stz .stzt h2{margin:0}.stzc{letter-spacing:.18em;color:var(--gold)}.stzg{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.stzm{margin-top:6px;font-style:italic}.stzv{border-color:var(--red);color:var(--red)}.stzadd{border:1px dashed var(--gold);border-radius:10px;padding:10px;margin:8px 0;display:grid;gap:8px}.stzadd .row input{flex:1;min-width:0}.stz-pg details>:not(summary):not(.stzadd){pointer-events:none;opacity:.8}';
  document.head.appendChild(st);

  // aggancio al Grimorio: scheda in cima a Party e Combattimento, e tavolo rimandato dopo ogni ridisegno
  const vP = vPcs, vC = vCombat, r0 = r;
  vPcs = function () { return vStanza() + vP.apply(this, arguments); };
  vCombat = function () { return (stanza ? vStanza() : '') + vC.apply(this, arguments); };
  r = function () { allinea(); const x = r0.apply(this, arguments); blocca(); if (stanza) manda(); return x; };

  // I personaggi collegati da una Pergamena li muove solo il giocatore, dentro e fuori dallo scontro (FEDERICO 30/12).
  // Il master muove creature, PNG e i personaggi creati a mano; un personaggio del telefono lo può solo collocare
  // la prima volta, quando non è ancora sulla mappa.
  const nomeN = s => String(s || '').toLowerCase().trim();
  window.pgDelTelefono = (pid, nome) => S.pcs.some(p => (p.daTelefono || p.tel) && ((pid && p.id === pid) || (nome && nomeN(p.n) === nomeN(nome))));
  if (typeof mapTap === 'function') {
    const mt0 = mapTap;
    mapTap = function (x, y) {
      if (!(CAST && CAST.phase === 'aim') && !OBMODE) {
        const occ = S.cs.find(c => c.x === x && c.y === y), sel = msel(), c = !occ && S.cs.find(z => z.id === sel);
        const no = occ ? (occ.k === 'pc' && pgDelTelefono(occ.pid, occ.n) && occ) : (c && c.k === 'pc' && c.x != null && pgDelTelefono(c.pid, c.n) && c);
        if (no) { MAPSEL = null; MAPMSG = no.n + ' lo muove il giocatore dal suo telefono.'; r(); return; }
      }
      return mt0.apply(this, arguments);
    };
  }

  // se la stanza era aperta (app ricaricata), si riapre con lo stesso codice: i telefoni rientrano da soli
  const vecchio = localStorage.getItem(CHIAVE); if (vecchio) apri(vecchio);
})();
