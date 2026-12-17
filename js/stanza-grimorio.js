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
  const giocatori = () => stanza ? stanza.giocatori() : [];
  const pcDi = g => S.pcs.find(p => p.tel === g.id) || null;
  const invisibile = c => (c.c || []).some(x => (x.n || x) === 'Invisibile');
  const inCombattimento = () => S.cs.some(c => c.i != null);

  // ---------- Scheda dal telefono → Party ----------
  function riceviScheda(g, dati) {
    if (!dati || !dati.n) return;
    let p = pcDi(g) || S.pcs.find(x => !x.demo && !x.tel && norm(x.n) === norm(dati.n));
    const copia = JSON.parse(JSON.stringify(dati)); delete copia.id; delete copia.demo; delete copia.formato; delete copia.versione; delete copia.aggiornato;
    if (p) Object.assign(p, copia, { tel: g.id });
    else { p = Object.assign({ id: uid() }, copia, { tel: g.id }); if (!Array.isArray(p.ab)) p.ab = []; S.pcs.push(p); msg = p.n + ' è entrato nel party.'; }
    p.ab = (p.ab || []).map(a => a.id ? a : Object.assign({ id: uid() }, a));
    // se è già in combattimento, nome, PF massimi e CA seguono la scheda
    S.cs.filter(c => c.pid === p.id).forEach(c => { c.n = p.n; c.ac = +p.ac || c.ac; });
    save(); r();
  }

  // ---------- Avvio della partita ----------
  function avviaPartita() {
    let n = 0;
    giocatori().forEach(g => { const p = pcDi(g); if (p && !S.cs.some(c => c.pid === p.id)) { addRaw({ pid: p.id, n: p.n, i: null, hp: +p.hp || 1, ac: +p.ac || 10, k: 'pc' }); n++; } });
    msg = n ? `Partita avviata: ${n} ${n === 1 ? 'personaggio aggiunto' : 'personaggi aggiunti'} al combattimento. Tira l’iniziativa.` : 'Partita avviata: i personaggi erano già nel combattimento.';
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
    return { formato: 'tavolo', versione: 1, nome: 'Grimorio · round ' + (S.round || 1), w: m.w, h: m.h, metri: 1.5, caselle, muri: [], aperture: [], ostacoli: [], pedine, tua: mia ? mia.id : null, turno, combattimento: inCombattimento() };
  }
  function manda(subito) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!stanza) return;
      giocatori().forEach(g => { const t = tavoloPer(g); if (!t) return; const j = JSON.stringify(t); if (ultimi.get(g.id) === j) return; ultimi.set(g.id, j); stanza.invia(g.id, 'tavolo', t); });
    }, subito ? 0 : 150);
  }

  // ---------- Mossa dal telefono ----------
  function muovi(g, d) {
    const p = pcDi(g), c = p && S.cs.find(x => x.pid === p.id && x.id === d.id), m = S.map;
    const ok = c && m && Number.isInteger(+d.x) && Number.isInteger(+d.y) && d.x >= 0 && d.y >= 0 && d.x < m.w && d.y < m.h
      && !(m.ob || []).includes(d.x + ',' + d.y) && !S.cs.some(o => o !== c && o.x === +d.x && o.y === +d.y)
      && !(inCombattimento() && S.cs[S.turn] !== c); // in combattimento si muove solo nel suo turno
    if (ok) { c.x = +d.x; c.y = +d.y; save(); r(); }
    else { ultimi.delete(g.id); manda(true); } // rifiuto: il telefono torna alla posizione vera
  }

  // ---------- Apri / chiudi ----------
  function apri(codice) {
    if (stanza) return;
    stanza = Stanza.apri(codice, {
      stato: () => r(),
      codiceOccupato: c => { localStorage.setItem(CHIAVE, c); r(); },
      entra: g => { msg = (g.pg || g.nome || 'Un giocatore') + ' è entrato nella stanza.'; ultimi.delete(g.id); r(); manda(true); },
      esce: g => { msg = (g.pg || g.nome || 'Un giocatore') + ' è uscito dalla stanza.'; ultimi.delete(g.id); r(); },
      messaggio: (mm, g) => {
        if (mm.tipo === 'scheda') riceviScheda(g, mm.dati);
        else if (mm.tipo === 'muovi' && mm.dati) muovi(g, mm.dati);
      }
    });
    localStorage.setItem(CHIAVE, stanza.codice); r();
  }
  function chiudi() { if (stanza) stanza.chiudi(); stanza = null; ultimi.clear(); localStorage.removeItem(CHIAVE); msg = ''; r(); }
  window.stanzaApri = () => apri(); window.stanzaChiudi = chiudi; window.stanzaAvvia = avviaPartita;

  // ---------- Scheda "Stanza dei giocatori" ----------
  const STATI = { apertura: 'apertura…', aperta: 'aperta', rete: 'rete assente, riprovo…', chiusa: 'chiusa' };
  function vStanza() {
    if (!stanza) return `<section class="card stz"><div class="stzt"><h2>Stanza dei giocatori</h2><button class="pri" onclick="stanzaApri()">Apri la stanza</button></div><div class="sub">I giocatori entrano dalla Pergamena con un codice: la loro scheda arriva nel Party e vedono la mappa sul telefono.</div></section>`;
    const G = giocatori();
    return `<section class="card stz"><div class="stzt"><h2>Stanza <b class="stzc">${esc(stanza.codice)}</b></h2><button onclick="stanzaChiudi()">Chiudi</button></div>
<div class="sub">${esc(STATI[stanza.stato] || stanza.stato)} · ${G.length ? G.length + (G.length === 1 ? ' giocatore' : ' giocatori') : 'nessun giocatore: scrivete il codice nella Pergamena, scheda Tavolo'}</div>
${G.length ? `<div class="stzg">${G.map(g => { const p = pcDi(g); return `<span class="chip">${esc(p ? p.n : (g.pg || g.nome || 'Giocatore'))}${p ? ' · nel party' : ' · scheda in arrivo'}</span>`; }).join('')}</div>
<div class="row"><button class="pri" onclick="stanzaAvvia()">Avvia la partita</button></div>` : ''}
${msg ? `<div class="sub stzm">${esc(msg)}</div>` : ''}</section>`;
  }
  const st = document.createElement('style');
  st.textContent = '.stz .stzt{display:flex;align-items:center;justify-content:space-between;gap:8px}.stz .stzt h2{margin:0}.stzc{letter-spacing:.18em;color:var(--gold)}.stzg{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.stzm{margin-top:6px;font-style:italic}';
  document.head.appendChild(st);

  // aggancio al Grimorio: scheda in cima a Party e Combattimento, e tavolo rimandato dopo ogni ridisegno
  const vP = vPcs, vC = vCombat, r0 = r;
  vPcs = function () { return vStanza() + vP.apply(this, arguments); };
  vCombat = function () { return (stanza ? vStanza() : '') + vC.apply(this, arguments); };
  r = function () { const x = r0.apply(this, arguments); if (stanza) manda(); return x; };

  // se la stanza era aperta (app ricaricata), si riapre con lo stesso codice: i telefoni rientrano da soli
  const vecchio = localStorage.getItem(CHIAVE); if (vecchio) apri(vecchio);
})();
