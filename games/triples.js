// Triples — tap uncovered tiles into a 7-slot tray; three alike vanish.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const ICONS = ['🍓', '🍋', '🍇', '🥝', '🍑', '🫐', '🥕', '🌽', '🍄', '🌸', '🌻', '🐟', '🐝', '⭐', '🍪', '🧁', '🎈', '🔔'];
  const TRAY = 7;
  const COLS = 7, ROWS = 8; // board size in whole tiles; positions use half-tile units

  function rand(n) { return Math.floor(Math.random() * n); }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function generate(level) {
    const types = Math.min(8 + level, ICONS.length);
    const layers = Math.min(3 + Math.floor(level / 2), 7);
    const target = Math.min(36 + level * 12, 150);
    // Candidate positions per layer, as mirrored left/right pairs for a tidy look
    const layerPairs = [];
    let full = 0;
    for (let L = 0; L < layers; L++) {
      const off = L % 2; // odd layers sit half a tile offset
      const cols = COLS - off, rowStart = Math.floor(L / 2), rows = ROWS - off - rowStart;
      const pairs = [];
      for (let y = rowStart; y < rows; y++) {
        for (let x = 0; x < Math.ceil(cols / 2); x++) {
          const mx = cols - 1 - x;
          const pair = [{ x: x * 2 + off, y: y * 2 + off, z: L }];
          if (mx !== x) pair.push({ x: mx * 2 + off, y: y * 2 + off, z: L });
          pairs.push(pair);
        }
      }
      const w = 1 - L * 0.12;
      layerPairs.push({ pairs, w });
      full += pairs.reduce((a, p) => a + p.length, 0) * w;
    }
    const p = Math.min(1, target / full);
    let tiles = [];
    layerPairs.forEach(({ pairs, w }) => pairs.forEach((pair) => { if (Math.random() < p * w) tiles.push(...pair); }));
    // Trim to a multiple of 3 by dropping random top-layer tiles
    while (tiles.length % 3) {
      const topZ = Math.max(...tiles.map((t) => t.z));
      const tops = tiles.filter((t) => t.z === topZ);
      tiles.splice(tiles.indexOf(tops[rand(tops.length)]), 1);
    }
    const pool = [];
    const iconSet = shuffle(ICONS.slice()).slice(0, types);
    for (let i = 0; i < tiles.length / 3; i++) { const ic = iconSet[i % types]; pool.push(ic, ic, ic); }
    tiles = tiles.map((t, i) => ({ id: i, x: t.x, y: t.y, z: t.z, icon: null, gone: false }));
    const order = assignSolvable(tiles, pool, []);
    Object.defineProperty(tiles, 'winningOrder', { value: order.map((t) => t.id) }); // for testing
    return tiles;
  }

  const blocks = (o, t) => o !== t && o.z > t.z && Math.abs(o.x - t.x) < 2 && Math.abs(o.y - t.y) < 2;
  // Guarantee a win: pick a random order in which the tiles can actually be removed
  // (always taking an uncovered one), then give consecutive tiles in that order the
  // same picture. Anything already waiting in the tray gets finished first.
  function assignSolvable(live, pool, tray) {
    const rest = live.slice(), order = [];
    while (rest.length) {
      const free = rest.filter((t) => !rest.some((o) => blocks(o, t)));
      const pick = free[rand(free.length)];
      order.push(pick); rest.splice(rest.indexOf(pick), 1);
    }
    const counts = {};
    pool.forEach((ic) => (counts[ic] = (counts[ic] || 0) + 1));
    const inTray = {};
    tray.forEach((x) => (inTray[x.icon] = (inTray[x.icon] || 0) + 1));
    const seq = [];
    Object.entries(inTray).sort((a, b) => b[1] - a[1]).forEach(([ic, c]) => {
      for (let k = 0; k < (3 - (c % 3)) % 3 && counts[ic] > 0; k++) { seq.push(ic); counts[ic]--; }
    });
    const triples = [], loose = [];
    Object.entries(counts).forEach(([ic, c]) => {
      for (let k = 0; k < Math.floor(c / 3); k++) triples.push(ic);
      for (let k = 0; k < c % 3; k++) loose.push(ic);
    });
    shuffle(triples).forEach((ic) => seq.push(ic, ic, ic));
    seq.push(...loose);
    order.forEach((t, i) => (t.icon = seq[i]));
    return order;
  }

  function mount(stage, { barRight }) {
    let level = store.get('triples:level', 1);
    let saved = store.get('triples:state2', null);
    let tiles, tray, tools, history, busy = false, over = false;

    const wrap = el('div', 'tri-wrap');
    const hud = el('div', 'hud', '<div><small>Level</small><b id="t-level"></b></div><div><small>Tiles left</small><b id="t-left"></b></div>');
    const boardEl = el('div', 'tri-board');
    const trayEl = el('div', 'tray');
    const toolsEl = el('div', 'tools');
    const undoBtn = el('button', 'tool', '↶ Undo<span class="count"></span>');
    const shuffleBtn = el('button', 'tool', '🔀 Shuffle<span class="count"></span>');
    const backBtn = el('button', 'tool', '⤴ Return 3<span class="count"></span>');
    toolsEl.append(undoBtn, backBtn, shuffleBtn);
    wrap.append(hud, boardEl, trayEl, toolsEl);
    stage.appendChild(wrap);
    const levelEl = hud.querySelector('#t-level'), leftEl = hud.querySelector('#t-left');

    const restart = el('button', 'icon-btn small', '↻');
    restart.onclick = () => overlay(stage, {
      title: 'Restart level?', buttons: [{ label: 'Restart', onClick: () => startLevel(level) }, { label: 'Cancel', alt: true }],
    });
    barRight.appendChild(restart);

    function save() { store.set('triples:state2', { level, tiles, tray, tools }); }

    function startLevel(n) {
      level = n; store.set('triples:level', level);
      tiles = generate(level); tray = []; history = []; over = false; busy = false;
      tools = { undo: 1, shuffle: 1, back: 1 };
      save(); render();
    }

    function covered(t) {
      for (const o of tiles) {
        if (o.gone || o.z <= t.z) continue;
        if (Math.abs(o.x - t.x) < 2 && Math.abs(o.y - t.y) < 2) return true;
      }
      return false;
    }

    let tileSize = 40, ox = 0, oy = 0;
    function layout() {
      const live = tiles.filter((t) => !t.gone);
      const W = boardEl.clientWidth, H = boardEl.clientHeight;
      const maxX = Math.max(2, ...tiles.map((t) => t.x + 2)), maxY = Math.max(2, ...tiles.map((t) => t.y + 2));
      const unit = Math.min(W / (maxX + 0.4), (H - 8) / (maxY * 1.1 + 1), 30);
      tileSize = unit * 2;
      ox = (W - maxX * unit) / 2;
      oy = Math.max(0, (H - maxY * unit * 1.1) / 2);
      return { unit, live };
    }

    function render() {
      levelEl.textContent = level;
      leftEl.textContent = tiles.filter((t) => !t.gone).length + tray.length;
      const { unit } = layout();
      boardEl.innerHTML = '';
      const sorted = tiles.filter((t) => !t.gone).sort((a, b) => a.z - b.z || a.y - b.y);
      for (const t of sorted) {
        const d = el('div', 'tile' + (covered(t) ? ' covered' : ''), t.icon);
        d.style.left = ox + t.x * unit + 'px';
        d.style.top = oy + t.y * unit * 1.1 - t.z * 3 + 'px';
        d.style.width = tileSize - 3 + 'px';
        d.style.height = tileSize * 1.1 - 3 + 'px';
        d.style.fontSize = tileSize * 0.58 + 'px';
        d.style.zIndex = t.z * 100 + t.y;
        d.dataset.id = t.id;
        d.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(t); });
        boardEl.appendChild(d);
      }
      // tray
      const slot = Math.min(48, (wrap.clientWidth - 16 - 6 * 4 - 16) / TRAY);
      trayEl.innerHTML = '';
      for (let i = 0; i < TRAY; i++) {
        const s = el('div', 'slot');
        s.style.width = slot + 'px'; s.style.height = slot * 1.1 + 'px';
        if (tray[i]) {
          const tt = el('div', 'tile' + (tray[i].vanish ? ' vanish' : '') + (tray[i].arrive ? ' arriving' : ''), tray[i].icon);
          tt.dataset.id = tray[i].id;
          tt.style.fontSize = slot * 0.6 + 'px';
          s.appendChild(tt);
        }
        trayEl.appendChild(s);
      }
      for (const [btn, k] of [[undoBtn, 'undo'], [shuffleBtn, 'shuffle'], [backBtn, 'back']]) {
        btn.querySelector('.count').textContent = tools[k];
        btn.disabled = !tools[k];
      }
    }

    function snapshot() {
      return { tiles: tiles.map((t) => ({ ...t })), tray: tray.map((t) => ({ ...t })) };
    }

    function pick(t) {
      if (busy || over || t.gone || covered(t) || tray.length >= TRAY) return;
      history.push(snapshot());
      if (history.length > 20) history.shift();
      const fromNode = boardEl.querySelector(`[data-id="${t.id}"]`);
      const fromRect = fromNode && fromNode.getBoundingClientRect();
      const fontSize = fromNode ? fromNode.style.fontSize : '24px';
      t.gone = true;
      // insert next to matching icons
      let idx = tray.length;
      for (let i = tray.length - 1; i >= 0; i--) if (tray[i].icon === t.icon) { idx = i + 1; break; }
      const item = { id: t.id, icon: t.icon, arrive: true };
      tray.splice(idx, 0, item);
      buzz(6);
      const same = tray.filter((x) => x.icon === t.icon);
      if (same.length >= 3) {
        busy = true;
        render(); fly(fromRect, item, fontSize);
        setTimeout(() => {
        same.slice(0, 3).forEach((x) => (x.vanish = true));
        render();
        setTimeout(() => {
          let n = 0;
          tray = tray.filter((x) => !(x.icon === t.icon && x.vanish && n++ < 3));
          busy = false;
          history = []; // clearing a triple can't be undone
          buzz(20);
          save(); render(); check();
        }, 260);
        }, 230);
      } else {
        save(); render(); fly(fromRect, item, fontSize); check();
      }
    }

    // A copy of the tile glides from the board into its tray slot
    function fly(fromRect, item, fontSize) {
      const target = trayEl.querySelector(`[data-id="${item.id}"]`);
      const land = () => { item.arrive = false; const n = trayEl.querySelector(`[data-id="${item.id}"]`); if (n) n.classList.remove('arriving'); };
      if (!fromRect || !target) return land();
      const to = target.getBoundingClientRect();
      const f = el('div', 'tile flyer', item.icon);
      Object.assign(f.style, { left: fromRect.left + 'px', top: fromRect.top + 'px', width: fromRect.width + 'px', height: fromRect.height + 'px', fontSize });
      document.body.appendChild(f);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        f.style.transform = `translate(${to.left - fromRect.left}px, ${to.top - fromRect.top}px) scale(${to.width / fromRect.width}, ${to.height / fromRect.height})`;
      }));
      setTimeout(() => { f.remove(); land(); }, 210);
    }

    function check() {
      if (!tiles.some((t) => !t.gone) && !tray.length) {
        over = true;
        store.set('triples:level', level + 1);
        store.del('triples:state2');
        toast(stage, 'Cleared!');
        setTimeout(() => overlay(stage, {
          title: 'Level ' + level + ' cleared', text: 'Nice matching!',
          buttons: [{ label: 'Next level', onClick: () => startLevel(level + 1) }],
        }), 700);
      } else if (tray.length >= TRAY && !busy) {
        over = true;
        const canRescue = tools.undo > 0 || tools.back > 0;
        overlay(stage, {
          title: 'Tray full', text: canRescue ? 'Use a helper to keep going, or try again.' : 'Out of helpers — try again!',
          buttons: [
            ...(canRescue ? [{ label: 'Keep going', onClick: () => { over = false; } }] : []),
            { label: 'Retry level', alt: canRescue, onClick: () => startLevel(level) },
          ],
        });
      }
    }

    undoBtn.onclick = () => {
      if (!tools.undo || !history.length || busy) { if (!history.length) toast(stage, 'Nothing to undo'); return; }
      const s = history.pop();
      tiles = s.tiles; tray = s.tray; tools.undo--; over = false;
      save(); render();
    };
    shuffleBtn.onclick = () => {
      if (!tools.shuffle || busy) return;
      const live = tiles.filter((t) => !t.gone);
      assignSolvable(live, live.map((t) => t.icon), tray); // reshuffle into a winnable layout
      tools.shuffle--; history = [];
      save(); render();
    };
    backBtn.onclick = () => {
      if (!tools.back || busy || !tray.length) return;
      // Put up to 3 tray tiles back on top of the board in a free top row
      const taken = tray.splice(0, 3);
      const topZ = Math.max(0, ...tiles.filter((t) => !t.gone).map((t) => t.z)) + 1;
      const maxX = Math.max(...tiles.map((t) => t.x));
      const start = Math.max(0, Math.round(maxX / 2) - 3);
      taken.forEach((x, i) => {
        const t = tiles.find((tt) => tt.id === x.id);
        t.gone = false; t.z = topZ; t.x = start + i * 2 + (start % 2); t.y = 0;
      });
      tools.back--; history = []; over = false;
      save(); render();
    };

    if (saved && saved.level === level && saved.tiles) {
      tiles = saved.tiles; tray = saved.tray.filter((x) => !x.vanish).map((x) => ({ ...x, arrive: false })); tools = saved.tools; history = [];
      render(); check();
    } else startLevel(level);

    const ro = new ResizeObserver(() => render());
    ro.observe(boardEl);
    return () => ro.disconnect();
  }

  window.Arcade.register('triples', {
    title: 'Triples',
    mount,
    _test: { generate, assignSolvable, blocks },
    bestLabel: () => { const l = store.get('triples:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
