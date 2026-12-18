/* Partite salvate (passo 4 del progetto campagne).
   Una partita è il momento di gioco di una campagna: il party, lo scontro (combattenti, round, turno, mappa del Grimorio)
   e, se l'Atelier è collegato alla stanza, anche la sua mappa in gioco (nebbia, pedine, porte), salvata dall'Atelier
   con lo stesso id. Più partite per campagna; quella in corso si salva da sola mentre giochi.
   Scheda "Partite" in cima al Party: Nuova, Salva, Riprendi, Esporta, Importa, Elimina.
   Archivio in IndexedDB ('grimorio-partite'): non pesa sullo spazio dei dati del Grimorio. */
(function () {
  if (typeof vPcs !== 'function' || typeof r !== 'function') return;
  const DB = 'grimorio-partite', ST = 'partite';
  let elenco = [], msg = '', timer = 0, pronta = false;
  const apriDb = () => new Promise((ok, ko) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore(ST, { keyPath: 'id' }); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); });
  const tx = async (modo, f) => { const db = await apriDb(); return new Promise((ok, ko) => { const t = db.transaction(ST, modo), s = t.objectStore(ST), q = f(s); t.oncomplete = () => ok(q && q.result); t.onerror = () => ko(t.error); }); };
  const tutte = () => tx('readonly', s => s.getAll());
  const metti = p => tx('readwrite', s => s.put(p));
  const togli = id => tx('readwrite', s => s.delete(id));
  const uno = id => tx('readonly', s => s.get(id));
  async function ricarica() { try { elenco = (await tutte()).sort((a, b) => (b.aggiornata || '').localeCompare(a.aggiornata || '')); } catch (e) { elenco = []; } pronta = true; aggiornaScheda(); }

  const copia = o => JSON.parse(JSON.stringify(o));
  const istantanea = () => copia({ pcs: S.pcs, cs: S.cs, round: S.round, turn: S.turn, scontro: !!S.scontro, map: S.map || null, th: S.th || '' });
  const corrente = () => S.partita && S.partita.id ? S.partita : null;
  async function salva(silenzio) {
    const c = corrente(); if (!c) return;
    const p = { id: c.id, nome: c.nome, campagna: c.campagna || '', creata: c.creata || new Date().toISOString(), aggiornata: new Date().toISOString(), dati: istantanea() };
    try { await metti(p); if (!silenzio) msg = `Partita “${c.nome}” salvata.`; } catch (e) { msg = 'Salvataggio della partita non riuscito: ' + e.message; }
    // l'Atelier collegato salva la sua mappa in gioco con lo stesso id
    if (window.StanzaAtelier && StanzaAtelier.collegato() && StanzaAtelier.manda) StanzaAtelier.manda('partita-salva', { id: c.id, nome: c.nome });
    ricarica();
  }
  function nuova() {
    const e = $('ptn-nome'), nome = (e && e.value.trim()) || `Partita del ${new Date().toLocaleDateString('it-IT')}`;
    S.partita = { id: uid() + uid(), nome: nome.slice(0, 60), campagna: (($('ptn-camp') || {}).value || '').trim().slice(0, 60), creata: new Date().toISOString() };
    save(); salva(true); msg = `Nuova partita “${S.partita.nome}”: si salva da sola mentre giochi.`; r();
  }
  async function riprendi(id) {
    const p = await uno(id); if (!p) return;
    if (corrente() && corrente().id !== id) await salva(true); // prima metto via quella in corso
    const d = p.dati || {};
    Object.assign(S, { pcs: d.pcs || [], cs: d.cs || [], round: d.round || 1, turn: d.turn || 0, scontro: !!d.scontro, map: d.map || null, th: d.th || '' });
    S.partita = { id: p.id, nome: p.nome, campagna: p.campagna || '', creata: p.creata };
    save(); msg = `Ripresa la partita “${p.nome}”.`;
    if (window.StanzaAtelier && StanzaAtelier.collegato() && StanzaAtelier.manda) { StanzaAtelier.manda('partita-riprendi', { id: p.id, nome: p.nome }); msg += ' L’Atelier riapre la sua mappa.'; }
    r(); ricarica();
  }
  async function elimina(id) {
    const p = elenco.find(x => x.id === id); if (!p) return;
    if (!confirm(`Eliminare la partita “${p.nome}”? Il party e lo scontro di adesso restano.`)) return;
    await togli(id); if (corrente() && corrente().id === id) { delete S.partita; save(); }
    msg = `Partita “${p.nome}” eliminata.`; ricarica(); r();
  }
  function chiudi() { if (!corrente()) return; salva(true); msg = `Partita “${corrente().nome}” messa via: il Grimorio resta com’è, ma non si salva più lì.`; delete S.partita; save(); r(); }
  async function esporta(id) {
    const p = await uno(id); if (!p) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ formato: 'partita-grimorio', versione: 1, partita: p })], { type: 'application/json' }));
    a.download = 'partita-' + (p.nome || 'grimorio').toLowerCase().replace(/[^\w\-àèéìòù ]+/gi, '').replace(/\s+/g, '-') + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function importa() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      try { const o = JSON.parse(await f.text()); if (o.formato !== 'partita-grimorio' || !o.partita || !o.partita.id) throw new Error('non è una partita del Grimorio'); await metti(o.partita); msg = `Partita “${o.partita.nome}” importata: toccala per riprenderla.`; }
      catch (e) { msg = 'Impossibile importare: ' + e.message; }
      ricarica();
    };
    i.click();
  }
  window.Partite = { nuova, salva: () => salva(false), riprendi, elimina, chiudi, esporta, importa, corrente };

  const data = s => { try { return new Date(s).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  function vPartite() {
    const c = corrente(), altre = elenco.filter(p => !c || p.id !== c.id);
    return `<section class="card ptn"><div class="stzt"><h2>Partite</h2>${c ? '<button onclick="Partite.salva()">Salva ora</button>' : ''}</div>
${c ? `<div class="sub">In corso: <b>${esc(c.nome)}</b>${c.campagna ? ' · ' + esc(c.campagna) : ''} · si salva da sola mentre giochi${window.StanzaAtelier && StanzaAtelier.collegato() ? ', con la mappa dell’Atelier' : ''}. <button class="ptnl" onclick="Partite.chiudi()">Metti via</button></div>` : '<div class="sub">Nessuna partita in corso: creane una per salvare party, scontro e mappa di questa sessione (e riprenderli la prossima volta).</div>'}
<div class="row ptnn"><input id="ptn-nome" placeholder="Nome, es. Sessione 3: la torre"><input id="ptn-camp" placeholder="Campagna (facoltativo)" value="${esc(c && c.campagna || '')}"><button class="${c ? '' : 'pri'}" onclick="Partite.nuova()">Nuova partita</button></div>
${altre.length ? `<div class="ptnel">${altre.map(p => `<div class="ptnr"><div><b>${esc(p.nome)}</b><small>${p.campagna ? esc(p.campagna) + ' · ' : ''}${data(p.aggiornata)} · ${(p.dati && p.dati.pcs || []).length} personaggi${(p.dati && p.dati.cs || []).some(x => x.i != null) ? ' · scontro aperto' : ''}</small></div><button class="pri" onclick="Partite.riprendi('${p.id}')">Riprendi</button><button onclick="Partite.esporta('${p.id}')">Esporta</button><button class="x" onclick="Partite.elimina('${p.id}')" aria-label="Elimina ${esc(p.nome)}">✕</button></div>`).join('')}</div>` : pronta ? '' : '<div class="sub">Carico le partite…</div>'}
<div class="row"><button onclick="Partite.importa()">Importa partita da file</button>${c ? `<button onclick="Partite.esporta('${c.id}')">Esporta questa</button>` : ''}</div>
${msg ? `<div class="sub stzm">${esc(msg)}</div>` : ''}</section>`;
  }
  function aggiornaScheda() { document.querySelectorAll('.ptn').forEach(e => { e.outerHTML = vPartite(); }); }
  const st = document.createElement('style');
  st.textContent = '.ptn .stzt{display:flex;align-items:center;justify-content:space-between;gap:8px}.ptn .stzt h2{margin:0}.ptnn input{flex:1;min-width:0}.ptnel{display:grid;gap:6px;margin:8px 0}.ptnr{display:flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:10px;padding:6px 8px}.ptnr>div{flex:1;min-width:0;display:grid}.ptnr small{opacity:.75}.ptnl{padding:2px 8px;font-size:12px}';
  document.head.appendChild(st);
  const vP = vPcs;
  vPcs = function () { return vPartite() + vP.apply(this, arguments); };
  // salvataggio automatico della partita in corso: qualche secondo dopo ogni cambiamento
  const r0 = r;
  r = function () { const x = r0.apply(this, arguments); if (corrente()) { clearTimeout(timer); timer = setTimeout(() => salva(true), 4000); } return x; };
  addEventListener('pagehide', () => { if (corrente()) salva(true); });
  ricarica();
})();
