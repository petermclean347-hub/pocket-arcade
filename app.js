// Pocket Arcade — app shell: menu, routing, storage, shared UI helpers.
(function () {
  const games = {};
  let current = null; // { id, cleanup }

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem('pa:' + key); return v == null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem('pa:' + key, JSON.stringify(value)); } catch (e) {} },
    del(key) { try { localStorage.removeItem('pa:' + key); } catch (e) {} },
  };

  const $ = (sel) => document.querySelector(sel);
  const menu = $('#menu'), gameScreen = $('#game'), stage = $('#stage');
  const titleEl = $('#game-title'), barRight = $('#bar-right');

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function overlay(container, { title, big, text, buttons }) {
    const o = el('div', 'overlay');
    const box = el('div', 'box');
    box.appendChild(el('h2', '', title));
    if (big != null) box.appendChild(el('div', 'big', big));
    if (text) box.appendChild(el('p', '', text));
    buttons.forEach((b) => {
      const btn = el('button', 'btn' + (b.alt ? ' alt' : ''), b.label);
      btn.onclick = () => { o.remove(); b.onClick && b.onClick(); };
      box.appendChild(btn);
    });
    o.appendChild(box);
    container.appendChild(o);
    return o;
  }

  function toast(container, text) {
    const t = el('div', 'toast', text);
    container.appendChild(t);
    setTimeout(() => t.remove(), 950);
  }

  function buzz(ms) { if (navigator.vibrate) navigator.vibrate(ms || 10); }

  function refreshBests() {
    document.querySelectorAll('[data-best]').forEach((e) => {
      const g = games[e.dataset.best];
      e.textContent = g && g.bestLabel ? g.bestLabel() : '';
    });
  }

  function open(id) {
    const g = games[id];
    if (!g) return;
    close(false);
    titleEl.textContent = g.title;
    barRight.innerHTML = '';
    stage.innerHTML = '';
    menu.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    const cleanup = g.mount(stage, { barRight });
    current = { id, cleanup };
    store.set('last', id);
    if (location.hash !== '#' + id) history.pushState({ game: id }, '', '#' + id);
  }

  function close(updateHistory = true) {
    if (current) { try { current.cleanup && current.cleanup(); } catch (e) { console.error(e); } }
    current = null;
    stage.innerHTML = '';
    gameScreen.classList.add('hidden');
    menu.classList.remove('hidden');
    refreshBests();
    if (updateHistory && location.hash) history.pushState({}, '', location.pathname);
  }

  $('#back').onclick = () => close();
  window.addEventListener('popstate', () => {
    const id = location.hash.slice(1);
    if (games[id]) open(id); else close(false);
  });
  document.querySelectorAll('.card').forEach((c) => { c.onclick = () => open(c.dataset.game); });

  // Block pinch zoom on iOS (double-tap zoom is disabled via touch-action in CSS)
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  window.Arcade = {
    register(id, game) { games[id] = game; refreshBests(); },
    store, el, overlay, toast, buzz,
    start() {
      refreshBests();
      const id = location.hash.slice(1);
      if (games[id]) open(id);
    },
  };

  // Offline support
  const status = $('#offline-status');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
      .then(() => { status.textContent = '✓ Ready to play offline'; })
      .catch(() => { status.textContent = ''; });
  }
  window.addEventListener('load', () => window.Arcade.start());
})();
