/* Mappa del Grimorio come quella della Pergamena: griglia chiara a caselle, pedine tonde (eroi blu, creature rosse),
   ostacoli grigi, e gesti come una mappa del telefono:
   - un dito trascina e scorre la mappa (solo la mappa, non la pagina)
   - due dita avvicinano e allontanano (solo la mappa, l'app non si ingrandisce)
   - un tocco breve è l'azione della casella (seleziona, sposta, ostacolo, mira dell'incantesimo: quelle di sempre)
   - sul computer: rotella con Ctrl per lo zoom.
   Il master vede tutto. Zoom e posizione restano uguali tra un ridisegno e l'altro. */
(function () {
  if (typeof vMap !== 'function' || typeof r !== 'function') return;
  let Z = +localStorage.getItem('grimorio.mappaZoom') || 1, SX = 0, SY = 0;
  const ZMIN = .5, ZMAX = 3;

  const st = document.createElement('style');
  st.textContent = `
#mapc .mscroll.mg2{overflow:hidden;touch-action:none;overscroll-behavior:contain;user-select:none;-webkit-user-select:none;max-height:62vh;padding:0;border:1px solid #7b5b3b;border-radius:10px;background:#efe3c2}
#mapc .mg2 .mgrid{gap:0;margin:0;background:#efe3c2}
#mapc .mg2 .ml{color:#6b5238;background:#e6d6ad;font-size:11px;display:grid;place-items:center}
#mapc .mg2 .mc{width:100%;height:100%;min-height:0;align-self:stretch;background:#efe3c2;border:0;border-right:1px solid rgba(60,45,30,.22);border-bottom:1px solid rgba(60,45,30,.22);border-radius:0}
#mapc .mg2 .mc:active{background:#e3d6a6}
#mapc .mg2 .mc.ob{background:#efe3c2}
#mapc .mg2 .mc.ob .obx{width:72%;height:72%;border-radius:50%;background:rgba(90,82,72,.55);color:transparent !important;font-size:0 !important;display:block}
#mapc .mg2 .mc.turn{background:#f6dc93;box-shadow:inset 0 0 0 3px #d9a944}
#mapc .mg2 .mc.sel{outline:3px dashed #d9a944;outline-offset:-4px}
#mapc .mg2 .mc.obm{box-shadow:inset 0 0 0 1px #b9a874}
#mapc .mg2 .mc.aoe{background:#f0b7a6}
#mapc .mg2 .tk{width:84%;height:auto;aspect-ratio:1;max-height:84%;background:#fbf3de !important;color:#2a2320;border:3px solid #2b6fb8;box-shadow:none;font:700 clamp(11px,2.6vw,16px)/1 Almendra,Georgia,serif}
#mapc .mg2 .mc.mn .tk{border-color:#b23a2c}
#mapc .mg2 .mc.turn .tk{box-shadow:0 0 0 3px #d9a944}
#mapc .mg2 .mc.hitc .tk{box-shadow:0 0 0 3px #e8795f,0 0 10px 3px #e8795f}
#mapc .mg2zoom{font-size:12px;opacity:.75}`;
  document.head.appendChild(st);

  // zoom: la griglia cambia la misura delle caselle (grid-template), le pedine seguono
  function applica(box) {
    const g = box.querySelector('.mgrid'); if (!g) return;
    if (!g.dataset.base) g.dataset.base = g.style.gridTemplateColumns + '|' + g.style.gridTemplateRows;
    const [c, rr] = g.dataset.base.split('|'), k = s => s.replace(/(\d+(?:\.\d+)?)px/g, (_, n) => (+n * Z).toFixed(1) + 'px');
    g.style.gridTemplateColumns = k(c); g.style.gridTemplateRows = k(rr);
    g.querySelectorAll('.tk').forEach(t => { t.style.fontSize = Math.max(9, Math.round(15 * Z)) + 'px'; });
  }
  function gesti(box) {
    if (box._gesti) return; box._gesti = 1; box.classList.add('mg2');
    const P = new Map(); let tocco = null, pinza = null, blocca = false;
    const zoomA = (k, cx, cy) => {
      const r0 = box.getBoundingClientRect(), x = cx - r0.left, y = cy - r0.top, fx = (box.scrollLeft + x) / Z, fy = (box.scrollTop + y) / Z;
      const z = Math.max(ZMIN, Math.min(ZMAX, Z * k)); if (z === Z) return; Z = z; localStorage.setItem('grimorio.mappaZoom', Z.toFixed(3));
      applica(box); box.scrollLeft = fx * Z - x; box.scrollTop = fy * Z - y; SX = box.scrollLeft; SY = box.scrollTop;
    };
    box.addEventListener('pointerdown', e => {
      if (e.isPrimary) P.clear(); // dito nuovo = gesto nuovo: via le dita rimaste da un gesto interrotto
      P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (P.size === 1) { blocca = false; tocco = { x: e.clientX, y: e.clientY, sl: box.scrollLeft, st: box.scrollTop, mosso: false }; }
      else { blocca = true; tocco = null; const [a, b] = [...P.values()]; pinza = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; }
    });
    box.addEventListener('pointermove', e => {
      if (!P.has(e.pointerId)) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (P.size >= 2 && pinza) { const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1; zoomA(d / pinza.d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinza.d = d; return; }
      if (tocco) {
        const dx = e.clientX - tocco.x, dy = e.clientY - tocco.y; if (Math.abs(dx) + Math.abs(dy) > 8) { tocco.mosso = true; blocca = true; }
        if (tocco.mosso) { box.scrollLeft = tocco.sl - dx; box.scrollTop = tocco.st - dy; SX = box.scrollLeft; SY = box.scrollTop; }
      }
    });
    const fine = e => { P.delete(e.pointerId); if (P.size < 2) pinza = null; if (!P.size) tocco = null; };
    box.addEventListener('pointerup', fine); box.addEventListener('pointercancel', fine);
    // dopo un trascinamento o uno zoom il "click" della casella non vale: era un gesto, non un tocco
    box.addEventListener('click', e => { if (blocca) { e.stopPropagation(); e.preventDefault(); blocca = false; } }, true);
    box.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomA(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY); }, { passive: false });
    box.addEventListener('scroll', () => { SX = box.scrollLeft; SY = box.scrollTop; });
  }
  function aggancia() {
    const box = document.querySelector('#mapc .mscroll'); if (!box) return;
    gesti(box); box.classList.add('mg2'); applica(box); box.scrollLeft = SX; box.scrollTop = SY;
    const h = document.querySelector('#mapc .mapt h2');
    if (h && !h.querySelector('.mg2zoom')) h.insertAdjacentHTML('beforeend', ' <small class="mg2zoom">un dito scorre · due dita zoom</small>');
  }
  const r0 = r;
  r = function () { const box = document.querySelector('#mapc .mscroll'); if (box) { SX = box.scrollLeft; SY = box.scrollTop; } const x = r0.apply(this, arguments); aggancia(); return x; };
  addEventListener('load', aggancia);
})();
