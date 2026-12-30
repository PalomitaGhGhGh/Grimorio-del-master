/* Mappa dell'Atelier nel Grimorio (passo 2). Quando l'Atelier entra nella stanza del Grimorio, la mappa della scheda
   Combattimento diventa la sua, intera (il master vede tutto: anche nebbia, porte segrete e pedine nascoste),
   disegnata come sulla Pergamena e con gli stessi gesti: un dito scorre, due dita zoom, il tocco è l'azione.
   Tocchi del master:
   - pedina: la seleziona; poi una casella: la pedina ci va (sull'Atelier, e da lì a tutti i telefoni)
   - porta o passaggio segreto: un tocco la apre o la chiude (anche con lo zoom basso: si prende tutto il vano della porta)
   Usa window.StanzaAtelier (js/stanza-grimorio.js). */
(function () {
  if (typeof vMap !== 'function' || typeof r !== 'function') return;
  // vista: C = misura di una casella sullo schermo (px), OX/OY = dove sta l'angolo della mappa nella finestra.
  // La tela è grande quanto la finestra (non quanto la mappa): con mappe grandi e zoom alto una tela intera supera
  // i limiti del telefono e non si disegna più, per questo lo zoom con due dita sembrava non andare.
  let M = null, C = 0, OX = 0, OY = 0, CHIAVE = '', SEL = null, POSA = null, PORTA = null, INFO = '';
  const COL = ['#efe3c2', '#9cc3d8', '#e3d6a6', '#8d8478', '#e2d1ad'];
  const segmenti = m => { const s = []; for (let i = 0; i < m.punti.length - 1; i++) s.push([m.punti[i], m.punti[i + 1]]); if (m.chiuso && m.punti.length > 2) s.push([m.punti[m.punti.length - 1], m.punti[0]]); return s; };

  const st = document.createElement('style');
  st.textContent = `#mapc .tatl{overflow:hidden;touch-action:none;overscroll-behavior:contain;user-select:none;-webkit-user-select:none;max-height:62vh;border:1px solid #7b5b3b;border-radius:10px;background:#efe3c2}
#mapc .tatl canvas{display:block;touch-action:none}#mapc .tatlleg{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;opacity:.85;margin-top:6px}
#mapc .tatlposa{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 8px}#mapc .tatlposa span{font-size:13px;opacity:.85}#mapc .tatlposa button{padding:5px 10px;font-size:13px;border-color:#b23a2c}#mapc .tatlposa button.on{background:#d9a944;color:#2a2320}
#mapc .tatlmappe{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}#mapc .tatlmappe button{padding:5px 10px;font-size:13px}#mapc .tatlmappe button.on{background:#d9a944;color:#2a2320}
#mapc .tatlarr{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 8px;padding:8px 10px;border:2px solid #d9a944;border-radius:10px}#mapc .tatlarr span{flex:1 1 100%}
#mapc .tatlleg i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:4px;vertical-align:-1px}`;
  document.head.appendChild(st);

  function vMapAtelier() {
    const m = M;
    return `<section class="card mapc" id="mapc"><div class="mapt"><h2>Mappa dell’Atelier <small class="mg2zoom">un dito scorre · due dita zoom</small></h2></div>
${(m.mappe || []).length > 1 ? `<div class="tatlmappe">${m.mappe.map(x => `<button class="${x.origine === m.origine ? 'on' : ''}" onclick="StanzaAtelier.manda('guarda',{origine:'${esc(x.origine)}'})">${esc(x.nome)}${x.eroi ? ` · ${x.eroi} ${x.eroi === 1 ? 'eroe' : 'eroi'}` : ''}</button>`).join('')}</div>` : ''}
${m.arrivo ? `<div class="tatlarr"><span><b>${esc(m.arrivo.nome)}</b> è passato in <b>${esc(m.arrivo.verso)}</b>. Porti tutto il gruppo?</span><button class="pri" onclick="StanzaAtelier.manda('porta-gruppo',{si:1})">Porta tutto il gruppo</button><button onclick="StanzaAtelier.manda('porta-gruppo',{})">Solo lui</button></div>` : ''}
${daPosare()}<div class="tatl" id="tatl"><canvas id="tatlc"></canvas></div>
<div class="dmsg i" id="tatlmsg">${esc(INFO || 'Tocca una pedina e poi una casella per spostarla. Tocca una porta per aprirla o chiuderla.')}</div>
<div class="tatlleg"><span><i style="background:#2b6fb8"></i>Eroi</span><span><i style="background:#b23a2c"></i>Creature</span><span><i style="background:#8a4b1c"></i>Porta chiusa</span><span><i style="background:#5f9a3a"></i>Porta aperta</span><span><i style="background:#7d4fb0"></i>Passaggio segreto</span><span><i style="background:#1f6e80;border-radius:50%"></i>Passaggio</span><span><i style="background:#9cc3d8"></i>Acqua</span></div>
<div class="row" style="margin-top:6px"><button onclick="StanzaAtelier.portaCreature()">Porta nello scontro le creature dell’Atelier</button></div>
<div class="sub">${esc(m.nome || '')} · ${m.w}×${m.h} caselle · la mappa si cambia dall’Atelier (pedine, porte, luci, nebbia). Gli eroi si legano da soli per nome.</div></section>`;
  }
  // Combattenti del Grimorio che non hanno ancora una pedina sull'Atelier (mostri schierati dalla Ricerca, PNG,
  // personaggi fatti a mano): un tocco sul nome e poi sulla casella, e la pedina compare sull'Atelier e da lì ai
  // telefoni che la vedono (sotto la nebbia o nascosta no). I personaggi delle Pergamene li mette il loro giocatore.
  const senzaPedina = () => (typeof S !== 'undefined' ? S.cs : []).filter(c => !c.atl && !(c.k === 'pc' && window.pgDelTelefono && pgDelTelefono(c.pid, c.n)));
  function daPosare() {
    const l = senzaPedina(); if (!l.length) { POSA = null; return ''; }
    return `<div class="tatlposa"><span>Da mettere sulla mappa:</span>${l.map(c => `<button class="${POSA === c.id ? 'on' : ''}" onclick="TavolaAtelier.posa('${esc(c.id)}')">${esc(c.n)}</button>`).join('')}</div>`;
  }
  const v0 = vMap;
  vMap = function () { M = window.StanzaAtelier && StanzaAtelier.collegato() ? StanzaAtelier.mappa() : null; return M ? vMapAtelier() : v0.apply(this, arguments); };

  function disegna() {
    const tela = document.getElementById('tatlc'), box = document.getElementById('tatl'); if (!tela || !box || !M) return;
    const T = M, dpr = Math.min(devicePixelRatio || 1, 2), BW = Math.max(100, box.clientWidth), cf = BW / T.w;
    const BH = Math.round(Math.max(160, Math.min(innerHeight * .62, T.h * Math.max(cf, 16))));
    const chiave = [T.origine, T.w, T.h].join('|'); if (chiave !== CHIAVE || !C) { CHIAVE = chiave; C = Math.max(cf, 16); OX = 0; OY = 0; }
    lim(BW, BH);
    if (tela.width !== Math.round(BW * dpr) || tela.height !== Math.round(BH * dpr)) { tela.style.width = BW + 'px'; tela.style.height = BH + 'px'; tela.width = Math.round(BW * dpr); tela.height = Math.round(BH * dpr); }
    const g = tela.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#120e0b'; g.fillRect(0, 0, tela.width, tela.height);
    g.setTransform(dpr, 0, 0, dpr, OX * dpr, OY * dpr);
    const W = T.w * C, H = T.h * C, x0 = Math.max(0, Math.floor(-OX / C)), x1 = Math.min(T.w, Math.ceil((BW - OX) / C)), y0 = Math.max(0, Math.floor(-OY / C)), y1 = Math.min(T.h, Math.ceil((BH - OY) / C));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = +T.caselle[y * T.w + x] || 0;
      if (k === 9) { g.fillStyle = '#120e0b'; g.fillRect(x * C, y * C, C, C); continue; }
      g.fillStyle = COL[k] || COL[0]; g.fillRect(x * C, y * C, C, C);
      if (k === 2) { g.strokeStyle = '#b9a874'; g.lineWidth = 1; g.beginPath(); for (let q = -1; q < 2; q++) { g.moveTo(x * C + q * C / 2, y * C + C); g.lineTo(x * C + q * C / 2 + C, y * C); } g.stroke(); }
    }
    g.strokeStyle = 'rgba(60,45,30,.22)'; g.lineWidth = 1; g.beginPath();
    if (C >= 6) { for (let x = x0; x <= x1; x++) { g.moveTo(x * C + .5, y0 * C); g.lineTo(x * C + .5, y1 * C); }
    for (let y = y0; y <= y1; y++) { g.moveTo(x0 * C, y * C + .5); g.lineTo(x1 * C, y * C + .5); } }
    g.stroke();
    for (const o of T.ostacoli || []) { g.fillStyle = 'rgba(90,82,72,.55)'; g.beginPath(); g.arc(o.x * C, o.y * C, Math.max(.25, o.r) * C, 0, 7); g.fill(); }
    for (const q of T.passaggi || []) {
      const x = q.x * C, y = q.y * C, R = Math.max(7, C * .34);
      g.globalAlpha = q.nascosto ? .6 : 1; g.fillStyle = q.chiuso ? 'rgba(90,70,50,.85)' : q.nascosto ? 'rgba(125,79,176,.9)' : 'rgba(31,110,128,.88)'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
      g.strokeStyle = '#fbf3de'; g.lineWidth = Math.max(1.5, C * .06); g.setLineDash([3, 2]); g.beginPath(); g.arc(x, y, R - 2, 0, 7); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#fbf3de'; g.font = `700 ${Math.round(R * 1.1)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(q.chiuso ? '×' : '⇅', x, y + 1); g.globalAlpha = 1;
    }
    g.lineCap = 'round';
    for (const m of T.muri || []) segmenti(m).forEach(([a, b], i) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ap = (T.aperture || []).filter(q => q.muro === m.id && q.seg === i);
      const buchi = ap.filter(q => q.tipo !== 'segreta' || q.aperta).map(q => [q.t - q.larghezza / 2 / L, q.t + q.larghezza / 2 / L]).sort((p, q) => p[0] - q[0]);
      const tratto = (s, e) => { if (e - s < 1e-4) return; g.beginPath(); g.moveTo((a[0] + (b[0] - a[0]) * s) * C, (a[1] + (b[1] - a[1]) * s) * C); g.lineTo((a[0] + (b[0] - a[0]) * e) * C, (a[1] + (b[1] - a[1]) * e) * C); g.stroke(); };
      g.strokeStyle = '#2a2320'; g.lineWidth = Math.max(3, C * .16); let t0 = 0;
      for (const [s, e] of buchi) { tratto(t0, Math.max(t0, s)); t0 = Math.max(t0, e); } tratto(t0, 1);
      for (const q of ap) {
        if (q.tipo === 'arco') continue;
        const s = q.t - q.larghezza / 2 / L, e = q.t + q.larghezza / 2 / L;
        g.strokeStyle = q.tipo === 'finestra' ? '#5aa9d6' : q.tipo === 'segreta' ? '#7d4fb0' : q.aperta ? '#5f9a3a' : '#8a4b1c';
        g.lineWidth = Math.max(3, C * (q.tipo === 'finestra' ? .1 : .2)); if (q.aperta || q.tipo === 'segreta') g.setLineDash([C * .18, C * .12]);
        tratto(s, e); g.setLineDash([]);
        if (PORTA === q.id) { const x = a[0] + (b[0] - a[0]) * q.t, y = a[1] + (b[1] - a[1]) * q.t; g.strokeStyle = '#d9a944'; g.lineWidth = 2; g.beginPath(); g.arc(x * C, y * C, Math.max(.45, q.larghezza / 2) * C, 0, 7); g.stroke(); }
      }
    });
    for (const d of T.pedine || []) {
      const t = d.taglia || 1, cx = (d.x + t / 2) * C, cy = (d.y + t / 2) * C, R = t * C * .42, col = d.tipo === 'giocatore' ? '#2b6fb8' : d.tipo === 'png' ? '#c9a227' : '#b23a2c';
      const cb = StanzaAtelier.combattente(d.id), morto = cb && cb.k !== 'pc' && cb.hp <= 0;
      g.globalAlpha = d.nascosta || morto ? .45 : 1;
      if (StanzaAtelier.turno() === d.id) { g.fillStyle = 'rgba(217,169,68,.35)'; g.fillRect(d.x * C, d.y * C, t * C, t * C); g.strokeStyle = '#d9a944'; g.lineWidth = 3; g.strokeRect(d.x * C + 1.5, d.y * C + 1.5, t * C - 3, t * C - 3); }
      g.fillStyle = '#fbf3de'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); g.strokeStyle = col; g.lineWidth = Math.max(2, C * .1); g.stroke();
      if (SEL === d.id) { g.setLineDash([4, 3]); g.strokeStyle = '#d9a944'; g.lineWidth = 2; g.strokeRect(d.x * C + 2, d.y * C + 2, t * C - 4, t * C - 4); g.setLineDash([]); }
      g.fillStyle = '#2a2320'; g.font = `700 ${Math.round(R * .9)}px Almendra, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(d.nome || '?').split(/\s+/).map(s => s[0]).join('').slice(0, 2).toUpperCase(), cx, cy + 1); g.globalAlpha = 1;
    }
  }
  // tiene la mappa dentro la finestra: se è più piccola sta al centro, se è più grande non lascia vuoti ai bordi
  function lim(BW, BH) {
    if (!M) return; const W = M.w * C, H = M.h * C;
    OX = W <= BW ? (BW - W) / 2 : Math.min(0, Math.max(BW - W, OX));
    OY = H <= BH ? (BH - H) / 2 : Math.min(0, Math.max(BH - H, OY));
  }
  const msg = t => { INFO = t; const e = document.getElementById('tatlmsg'); if (e) e.textContent = t; };
  function tocca(e) {
    const tela = document.getElementById('tatlc'); if (!tela || !M) return;
    const rc = tela.getBoundingClientRect(), px = (e.clientX - rc.left - OX) / C, py = (e.clientY - rc.top - OY) / C, cx = Math.floor(px), cy = Math.floor(py), T = M;
    // porte prima delle pedine: sono sottili e stanno sui bordi
    for (const m of T.muri || []) for (const [i, [a, b]] of segmenti(m).entries()) for (const q of (T.aperture || []).filter(q => q.muro === m.id && q.seg === i)) {
      if (q.tipo === 'arco' || q.tipo === 'finestra') continue;
      const x = a[0] + (b[0] - a[0]) * q.t, y = a[1] + (b[1] - a[1]) * q.t;
      // distanza dal vano della porta (un segmento lungo il muro), con un margine di almeno ~20 px sullo schermo:
      // prima contava solo un cerchietto al centro, piccolissimo sul telefono, e servivano due tocchi
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, mezzo = Math.max(.3, (q.larghezza || 1) / 2);
      const lungo = (px - x) * ux + (py - y) * uy, largo = (px - x) * -uy + (py - y) * ux, marg = Math.max(.35, 20 / C);
      if (Math.abs(lungo) <= mezzo + marg * .5 && Math.abs(largo) <= marg) {
        const nome = q.tipo === 'segreta' ? 'Passaggio segreto' : 'Porta';
        PORTA = q.id; SEL = null;
        q.aperta = !q.aperta; StanzaAtelier.porta(q.id, q.aperta); msg(`${nome} ${q.aperta ? 'aperta' : 'chiusa'}${q.tipo === 'segreta' ? (q.aperta ? ': ora i giocatori la vedono' : ': torna nascosta ai giocatori') : ''}. Tocca ancora per ${q.aperta ? 'chiuderla' : 'aprirla'}.`); disegna(); return;
      }
    }
    PORTA = null;
    if (POSA) {
      const c = (S.cs || []).find(q => q.id === POSA); POSA = null;
      if (c && cx >= 0 && cy >= 0 && cx < T.w && cy < T.h) {
        const tipo = c.k === 'pc' ? 'giocatore' : c.k === 'np' || c.k === 'png' ? 'png' : 'creatura';
        StanzaAtelier.manda('pedina-nuova', { nome: c.n, tipo, x: cx + (T.ox || 0), y: cy + (T.oy || 0) });
        (T.pedine = T.pedine || []).push({ id: 'attesa-' + c.id, nome: c.n, tipo, x: cx, y: cy, taglia: 1 }); msg(`${c.n} messo sulla mappa.`); disegna(); return;
      }
      msg('Pedina non messa: tocca una casella dentro la mappa.'); r(); return;
    }
    const ped = [...(T.pedine || [])].reverse().find(d => px >= d.x && py >= d.y && px < d.x + (d.taglia || 1) && py < d.y + (d.taglia || 1));
    if (ped && ped.tipo === 'giocatore' && window.pgDelTelefono && pgDelTelefono((StanzaAtelier.combattente(ped.id) || {}).pid, ped.nome)) { SEL = null; msg(`${ped.nome} lo muove il giocatore dal suo telefono.`); disegna(); return; }
    if (ped) { const cb = StanzaAtelier.combattente(ped.id), pf = cb ? ` · ${cb.hp}/${cb.max} PF${cb.i != null ? ' · iniziativa ' + cb.i : ''}` : ' · non è nello scontro'; SEL = SEL === ped.id ? null : ped.id; msg(SEL ? `${ped.nome}${pf}${ped.nascosta ? ' (nascosta ai giocatori)' : ''}: tocca la casella dove spostarla.` : 'Pedina lasciata.'); disegna(); return; }
    if (SEL) {
      if (cx < 0 || cy < 0 || cx >= T.w || cy >= T.h) return;
      const d = T.pedine.find(q => q.id === SEL); if (d) { d.x = cx; d.y = cy; StanzaAtelier.muovi(SEL, cx + (T.ox || 0), cy + (T.oy || 0)); msg(`${d.nome} spostato.`); }
      SEL = null; disegna(); return;
    }
    const pz = (T.passaggi || []).find(q => Math.hypot(px - q.x, py - q.y) < .6);
    if (pz) { msg(`${pz.nome} verso ${pz.verso || 'un’altra mappa'}${pz.chiuso ? ' · chiuso' : ''}${pz.nascosto ? ' · nascosto ai giocatori' : ''}. Si apre e si chiude dall’Atelier o con una tappa.`); return; }
    const k = +T.caselle[cy * T.w + cx] || 0; msg(['Terreno libero.', 'Acqua: terreno difficile.', 'Terreno difficile.', 'Roccia: non si passa.', 'Pavimento.', '', '', '', '', 'Fuori dalla mappa.'][k] || '');
  }
  function gesti(box) {
    if (box._gesti) return; box._gesti = 1;
    const P = new Map(); let t0 = null, pz = null, ridis = 0;
    const ancora = () => { if (!ridis) ridis = requestAnimationFrame(() => { ridis = 0; disegna(); }); };
    const zoomA = (k, cx, cy) => {
      if (!M) return; const r0 = box.getBoundingClientRect(), x = cx - r0.left, y = cy - r0.top, cf = box.clientWidth / M.w;
      const c = Math.max(Math.min(cf, 16), Math.min(90, C * k)); if (c === C) return;
      const mx = (x - OX) / C, my = (y - OY) / C; C = c; OX = x - mx * C; OY = y - my * C; ancora();
    };
    box.addEventListener('pointerdown', e => {
      if (e.isPrimary) P.clear(); // un dito nuovo = gesto nuovo: niente dita "rimaste" da un gesto interrotto
      try { box.setPointerCapture(e.pointerId); } catch (x) {} P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (P.size === 1) t0 = { x: e.clientX, y: e.clientY, t: Date.now(), ox: OX, oy: OY, mosso: false };
      else { t0 = null; const [a, b] = [...P.values()]; pz = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
    });
    box.addEventListener('pointermove', e => {
      if (!P.has(e.pointerId)) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (P.size >= 2 && pz) {
        const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        OX += mx - pz.mx; OY += my - pz.my; zoomA(d / pz.d, mx, my); pz.d = d; pz.mx = mx; pz.my = my; ancora(); return;
      }
      if (t0) { const dx = e.clientX - t0.x, dy = e.clientY - t0.y; if (Math.abs(dx) + Math.abs(dy) > 8) t0.mosso = true; if (t0.mosso) { OX = t0.ox + dx; OY = t0.oy + dy; ancora(); } }
    });
    const fine = e => { if (!P.has(e.pointerId)) return; P.delete(e.pointerId); if (t0 && !t0.mosso && e.type === 'pointerup' && Date.now() - t0.t < 600) tocca(e); if (P.size < 2) pz = null; if (!P.size) t0 = null; };
    box.addEventListener('pointerup', fine); box.addEventListener('pointercancel', fine);
    box.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomA(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY); }, { passive: false });
    addEventListener('resize', ancora);
  }
  function aggancia() { const box = document.getElementById('tatl'); if (!box || !M) return; gesti(box); disegna(); }
  const r0 = r;
  r = function () { const x = r0.apply(this, arguments); aggancia(); return x; };
  // nuova mappa dall'Atelier: se la scheda Combattimento è aperta, ridisegno (la prima volta tutta la pagina)
  window.TavolaAtelier = {
    vista: () => ({ C, OX, OY }),
    posa(id) { POSA = POSA === id ? null : id; SEL = null; const c = POSA && S.cs.find(q => q.id === POSA); INFO = c ? `Tocca la casella dove mettere ${c.n}.` : ''; r(); },
    aggiorna(d) {
      const prima = M; M = d;
      const sopra = x => JSON.stringify([x && x.origine, x && x.mappe, x && x.arrivo]);
      if (typeof tab === 'undefined' || tab !== 'combat') return;
      if (!prima || !document.getElementById('tatl') || sopra(prima) !== sopra(d)) { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; const y = scrollY; r(); scrollTo(0, y); }
      else disegna();
    },
  };
})();
