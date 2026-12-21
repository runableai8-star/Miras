/* Miras bar.js v6 — статичная панель v3 (геометрия в CSS/SVG) */
(function () {
  'use strict';
  const island = document.getElementById('island');
  if (!island) return;
  const tabs = [...island.querySelectorAll('.tabbtn')];
  function setTab(n) { tabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === n)); }
  tabs.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  window.MirasBar = {
    player() {}, close() {}, state() { return 'player'; }, setTab,
    setPlayPaused(p) { const b = document.getElementById('miniPlay'); if (b) b.classList.toggle('paused', !!p); }
  };
})();
