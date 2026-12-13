// Parking — tap cars to drive them out; a car only leaves if its path to the edge is clear.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const COLORS = ['#e8364f', '#ffc21a', '#2fbf5b', '#2f8fff', '#8a55f0', '#ff7a1a', '#16c2c9', '#ff5fb0', '#f2f2f7', '#3a3f4f'];
  const DIRS = { r: [0, 1], l: [0, -1], d: [1, 0], u: [-1, 0] };

  function cellsOf(car) {
    const out = [];
    const horiz = car.dir === 'l' || car.dir === 'r';
    for (let i = 0; i < car.len; i++) out.push(horiz ? [car.r, car.c + i] : [car.r + i, car.c]);
    return out;
  }
  // Cells from the car's front to the board edge, in driving order
  function pathOf(car, N) {
    const [dr, dc] = DIRS[car.dir];
    const cells = cellsOf(car);
    let [r, c] = (car.dir === 'r' || car.dir === 'd') ? cells[cells.length - 1] : cells[0];
    const out = [];
    for (;;) { r += dr; c += dc; if (r < 0 || c < 0 || r >= N || c >= N) break; out.push([r, c]); }
    return out;
  }

  // Cars are added one at a time, each with a path clear of all earlier cars,
  // so removing them in reverse order always works: every level is solvable.
  function generate(level) {
    const N = Math.min(7 + Math.floor((level - 1) / 2), 10);
    const target = Math.floor((N * N * Math.min(0.72 + level * 0.02, 0.9)) / 2.3);
    let bestSet = [];
    for (let round = 0; round < 6; round++) {
      const occ = Array.from({ length: N }, () => Array(N).fill(false));
      const cars = [];
      for (let tries = 0; tries < 6000 && cars.length < target; tries++) {
        const dir = 'rldu'[Math.floor(Math.random() * 4)];
        const len = Math.random() < 0.45 ? 3 : 2;
        const horiz = dir === 'l' || dir === 'r';
        const r = Math.floor(Math.random() * (horiz ? N : N - len + 1));
        const c = Math.floor(Math.random() * (horiz ? N - len + 1 : N));
        const car = { r, c, len, dir };
        if (cellsOf(car).some(([a, b]) => occ[a][b])) continue;
        if (pathOf(car, N).some(([a, b]) => occ[a][b])) continue;
        cellsOf(car).forEach(([a, b]) => (occ[a][b] = true));
        cars.push(car);
      }
      if (cars.length > bestSet.length) bestSet = cars;
      if (cars.length >= target) break;
    }
    bestSet.forEach((car, i) => { car.id = i; car.color = Math.floor(Math.random() * COLORS.length); });
    return { N, cars: bestSet };
  }

  function mount(stage, { barRight }) {
    let level = store.get('parking:level', 1);
    let saved = store.get('parking:state', null);
    const LIVES = 3;
    let N, cars, moves = 0, lives = LIVES, done = false;

    const wrap = el('div');
    wrap.style.cssText = 'height:100%;display:flex;flex-direction:column;border-radius:20px;background:radial-gradient(120% 80% at 50% 40%,#7c8aa8,#3d4760);';
    const hud = el('div', 'hud', '<div><small>Level</small><b id="k-level"></b></div><div><small>Cars left</small><b id="k-left"></b></div><div><small>Bumps left</small><b id="k-moves"></b></div>');
    const area = el('div');
    area.style.cssText = 'flex:1;min-height:0;display:grid;place-items:center;';
    const lot = el('div', 'lot');
    area.appendChild(lot);
    const hint = el('div', '', 'Tap a car to drive it out. Only 3 bumps allowed!');
    hint.style.cssText = 'text-align:center;color:var(--muted);font-size:13px;padding:8px 0 4px;';
    wrap.append(hud, area, hint);
    stage.appendChild(wrap);
    const levelEl = hud.querySelector('#k-level'), leftEl = hud.querySelector('#k-left'), movesEl = hud.querySelector('#k-moves');

    const restart = el('button', 'icon-btn small', '↻');
    restart.onclick = () => overlay(stage, {
      title: 'Restart level?', buttons: [{ label: 'Restart', onClick: () => startLevel(level, true) }, { label: 'Cancel', alt: true }],
    });
    barRight.appendChild(restart);

    let initial = null;
    function save() { store.set('parking:state', { level, N, cars, initial, moves, lives }); }
    function startLevel(n, sameLayout) {
      level = n; store.set('parking:level', level);
      if (sameLayout && initial) { cars = initial.map((c) => ({ ...c })); }
      else { const g = generate(level); N = g.N; cars = g.cars; initial = cars.map((c) => ({ ...c })); }
      moves = 0; lives = LIVES; done = false;
      save(); render();
    }

    let cell = 40;
    const nodes = new Map();
    function render() {
      levelEl.textContent = level; leftEl.textContent = cars.length; movesEl.textContent = '❤️'.repeat(lives) || '—';
      const size = Math.min(area.clientWidth - 8, area.clientHeight - 8);
      cell = Math.floor(size / N);
      lot.style.width = lot.style.height = cell * N + 'px';
      lot.style.backgroundSize = cell + 'px ' + cell + 'px';
      lot.innerHTML = ''; nodes.clear();
      cars.forEach((car) => lot.appendChild(carNode(car)));
    }
    function carNode(car) {
      const horiz = car.dir === 'l' || car.dir === 'r';
      const pad = cell * 0.08;
      const L = car.len * cell - pad * 2, T = cell - pad * 2;
      const d = el('div', 'car' + (car.len === 3 ? ' long' : ''));
      d.style.left = car.c * cell + pad + 'px';
      d.style.top = car.r * cell + pad + 'px';
      d.style.width = (horiz ? L : T) + 'px';
      d.style.height = (horiz ? T : L) + 'px';
      d.style.setProperty('--c', COLORS[car.color]);
      // Every car is drawn facing right, then rotated to its direction
      const shape = el('div', 'shape',
        '<i class="wheel w1"></i><i class="wheel w2"></i><i class="wheel w3"></i><i class="wheel w4"></i>' +
        '<div class="body"><div class="cabin"><i class="ws"></i><i class="rw"></i></div>' +
        '<i class="hl h1"></i><i class="hl h2"></i><i class="tl t1"></i><i class="tl t2"></i></div>');
      shape.style.width = L + 'px'; shape.style.height = T + 'px';
      if (!horiz) { shape.style.left = (T - L) / 2 + 'px'; shape.style.top = (L - T) / 2 + 'px'; }
      shape.style.transform = 'rotate(' + { r: 0, l: 180, d: 90, u: -90 }[car.dir] + 'deg)';
      d.appendChild(shape);
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(car, d); });
      nodes.set(car.id, d);
      return d;
    }

    function tap(car, node) {
      if (done || node.dataset.busy) return;
      moves++;
      const occ = new Set();
      cars.forEach((o) => { if (o !== car) cellsOf(o).forEach(([a, b]) => occ.add(a * 100 + b)); });
      const path = pathOf(car, N);
      let free = 0;
      while (free < path.length && !occ.has(path[free][0] * 100 + path[free][1])) free++;
      const [dr, dc] = DIRS[car.dir];
      node.dataset.busy = '1';
      if (free === path.length) {
        // drive away
        cars = cars.filter((o) => o !== car);
        const dist = (free + car.len + 2) * cell;
        node.style.transition = 'transform .45s cubic-bezier(.5,0,.9,.6), opacity .45s';
        node.style.transform = `translate(${dc * dist}px, ${dr * dist}px)`;
        node.style.opacity = '0.2';
        node.style.zIndex = 5;
        buzz(10);
        setTimeout(() => node.remove(), 460);
        leftEl.textContent = cars.length;
        save();
        if (!cars.length) win();
      } else {
        // bump into the blocker and bounce back
        const dist = free * cell + cell * 0.15;
        node.style.transition = `transform ${0.08 + free * 0.05}s ease-in`;
        node.style.transform = `translate(${dc * dist}px, ${dr * dist}px)`;
        setTimeout(() => {
          buzz(30);
          node.classList.add('hit');
          node.style.transition = 'transform .25s ease-out';
          node.style.transform = '';
          setTimeout(() => { node.classList.remove('hit'); delete node.dataset.busy; }, 260);
        }, (0.08 + free * 0.05) * 1000);
        lives--;
        movesEl.textContent = '❤️'.repeat(lives) || '—';
        save();
        if (lives <= 0) {
          done = true;
          setTimeout(() => overlay(stage, {
            title: 'Crashed out!', text: 'Three bumps and you\'re out. Plan your moves before tapping.',
            buttons: [{ label: 'Try again', onClick: () => startLevel(level, true) }],
          }), 450);
        }
      }
    }

    function win() {
      done = true;
      store.set('parking:level', level + 1);
      store.del('parking:state');
      const perfect = lives === LIVES;
      setTimeout(() => {
        toast(stage, perfect ? 'Perfect!' : 'Lot cleared!');
        setTimeout(() => overlay(stage, {
          title: 'Level ' + level + ' cleared', text: perfect ? '⭐ No bumps at all!' : 'Bumps left: ' + lives,
          buttons: [{ label: 'Next level', onClick: () => startLevel(level + 1) }],
        }), 600);
      }, 300);
    }

    if (saved && saved.level === level && saved.cars) {
      N = saved.N; cars = saved.cars; initial = saved.initial; moves = saved.moves || 0; lives = saved.lives ?? LIVES;
      if (lives <= 0) { cars = initial.map((c) => ({ ...c })); lives = LIVES; moves = 0; }
      requestAnimationFrame(render);
    } else requestAnimationFrame(() => startLevel(level));

    const ro = new ResizeObserver(() => { if (N) render(); });
    ro.observe(area);
    return () => ro.disconnect();
  }

  window.Arcade.register('parking', {
    title: 'Parking',
    mount,
    _test: { generate, cellsOf, pathOf },
    bestLabel: () => { const l = store.get('parking:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
