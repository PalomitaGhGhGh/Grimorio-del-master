/* Ridisegno senza lampeggi.
   Il Grimorio ridisegna la pagina scrivendo tutto l'HTML di <main> a ogni tocco. Sui telefoni Android questo
   fa vedere per un fotogramma la pagina vuota (un lampo), e chi sta scrivendo perde il campo.
   Qui la scrittura di main.innerHTML viene intercettata: invece di buttare via tutto, si confronta il nuovo HTML
   con quello sulla pagina e si cambiano solo i pezzi diversi. Il codice del Grimorio non cambia.
   Cambio di scheda e Dadi (dado 3D) restano come prima: lì si rifà tutto. */
(function () {
  const main = document.getElementById('main'); if (!main) return;
  const vero = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  let schedaPrima = null;
  const campo = n => n.nodeName === 'INPUT' || n.nodeName === 'TEXTAREA' || n.nodeName === 'SELECT';

  function attributi(a, b) {
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
  function valori(a, b) {
    if (a === document.activeElement) return; // chi sta scrivendo non viene disturbato
    if (a.nodeName === 'INPUT') {
      if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
      else { const v = b.getAttribute('value') || ''; if (a.value !== v) a.value = v; }
    } else if (a.nodeName === 'TEXTAREA') { const v = b.textContent; if (a.value !== v) a.value = v; }
    else if (a.nodeName === 'SELECT') { const i = [...b.options].findIndex(o => o.hasAttribute('selected')); a.selectedIndex = i < 0 ? 0 : i; }
  }
  function allinea(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeName === 'CANVAS') { a.replaceWith(b); return; }
    attributi(a, b);
    figli(a, b);
    if (campo(a)) valori(a, b);
  }
  function figli(a, b) {
    const A = [...a.childNodes], B = [...b.childNodes];
    for (let i = 0; i < B.length; i++) { if (i < A.length) allinea(A[i], B[i]); else a.appendChild(B[i]); }
    for (let i = B.length; i < A.length; i++) A[i].remove();
  }

  Object.defineProperty(main, 'innerHTML', {
    configurable: true,
    get() { return vero.get.call(this); },
    set(html) {
      const scheda = typeof tab === 'string' ? tab : null;
      // primo disegno, cambio di scheda o Dadi: come prima, si rifà tutto
      if (scheda !== schedaPrima || scheda === 'dice' || !this.firstChild) { schedaPrima = scheda; vero.set.call(this, html); return; }
      const t = document.createElement('template'); vero.set.call(t, html);
      try { figli(this, t.content); } catch (e) { vero.set.call(this, html); } // qualunque intoppo: si torna al modo vecchio
    }
  });
})();
