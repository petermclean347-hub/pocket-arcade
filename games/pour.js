// Pour — sort coloured balls so every tube holds a single colour.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const CAP = 4;
  const COLORS = ['#ff5e7a', '#ffcc4d', '#5fe0a0', '#4fb4ff', '#b18cff', '#ff9a3d',
    '#4de0d6', '#ff8ad8', '#9be34d', '#f4f1ff', '#7a7f99', '#c9864a'];

  const top = (t) => t[t.length - 1];
  const uniform = (t) => t.every((x) => x === t[0]);
  const isDone = (t) => t.length === CAP && uniform(t);
  const solved = (tubes) => tubes.every((t) => t.length === 0 || isDone(t));

  function canMove(tubes, a, b) {
    const A = tubes[a], B = tubes[b];
    if (a === b || !A.length || B.length >= CAP) return false;
    return !B.length || top(B) === top(A);
  }
  function doMove(tubes, a, b) {
    const A = tubes[a], B = tubes[b], c = top(A);
    let n = 0;
    while (A.length && top(A) === c && B.length < CAP) { B.push(A.pop()); n++; }
    return n;
  }

  // Depth-first solver used to guarantee every generated level is solvable.
  function solvable(start) {
    const seen = new Set();
    let nodes = 0;
    const key = (ts) => ts.map((t) => t.join(',')).sort().join('|');
    function dfs(ts) {
      if (solved(ts)) return true;
      if (++nodes > 40000) return null;
      const k = key(ts);
      if (seen.has(k)) return false;
      seen.add(k);
      for (let a = 0; a < ts.length; a++) {
        for (let b = 0; b < ts.length; b++) {
          if (!canMove(ts, a, b)) continue;
          if (!ts[b].length && uniform(ts[a])) continue; // pointless
          const next = ts.map((t) => t.slice());
          doMove(next, a, b);
          const r = dfs(next);
          if (r) return true;
          if (r === null) return null;
        }
      }
      return false;
    }
    return dfs(start) === true;
  }

  function generate(level) {
    const colors = Math.min(5 + Math.floor((level - 1) / 2), COLORS.length);
    for (let attempt = 0; attempt < 200; attempt++) {
      const balls = [];
      for (let c = 0; c < colors; c++) for (let i = 0; i < CAP; i++) balls.push(c);
      for (let i = balls.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [balls[i], balls[j]] = [balls[j], balls[i]];
      }
      const tubes = [];
      for (let c = 0; c < colors; c++) tubes.push(balls.slice(c * CAP, c * CAP + CAP));
      tubes.push([], []);
      if (tubes.some((t) => isDone(t))) continue;
      if (solvable(tubes.map((t) => t.slice()))) return tubes;
    }
    // Fallback (practically never reached)
    const tubes = [];
    for (let c = 0; c < colors; c++) tubes.push([]);
    let i = 0;
    for (let r = 0; r < CAP; r++) for (let c = 0; c < colors; c++) tubes[(c + r) % colors].push(c);
    tubes.push([], []);
    return tubes;
  }

  function mount(stage, { barRight }) {
    let saved = store.get('pour:state', null);
    let level = store.get('pour:level', 1);
    const UNDOS = 5;
    let tubes, initial, extraUsed, undos = UNDOS, history = [], sel = -1;

    const wrap = el('div', 'pour-wrap');
    const hud = el('div', 'hud', '<div><small>Level</small><b id="p-level"></b></div>');
    const board = el('div', 'pour-board');
    const tools = el('div', 'tools');
    const undoBtn = el('button', 'tool', '↶ Undo');
    const restartBtn = el('button', 'tool', '↻ Restart');
    const addBtn = el('button', 'tool', '+ Tube');
    tools.append(undoBtn, restartBtn, addBtn);
    wrap.append(hud, board, tools);
    stage.appendChild(wrap);
    const levelEl = hud.querySelector('#p-level');

    const skipBtn = el('button', 'icon-btn small', '⏭');
    skipBtn.title = 'Skip level';
    skipBtn.onclick = () => overlay(stage, {
      title: 'Skip level?', text: 'Jump straight to a fresh puzzle.',
      buttons: [{ label: 'Skip', onClick: () => startLevel(level + 1) }, { label: 'Cancel', alt: true }],
    });
    barRight.appendChild(skipBtn);

    function save() { store.set('pour:state', { level, tubes, initial, extraUsed, undos }); }

    function startLevel(n) {
      level = n;
      store.set('pour:level', level);
      tubes = generate(level);
      initial = tubes.map((t) => t.slice());
      extraUsed = false; undos = UNDOS; history = []; sel = -1;
      save();
      render();
    }

    function layout() {
      const n = tubes.length;
      const W = board.clientWidth || stage.clientWidth, H = board.clientHeight || stage.clientHeight * 0.7;
      const rows = n > 7 ? 2 : 1;
      const perRow = Math.ceil(n / rows);
      const byW = (W - (perRow - 1) * 14) / perRow - 14;
      const byH = ((H - (rows - 1) * 18 - 20) / rows - 30) / (CAP + 0.6);
      return Math.max(16, Math.floor(Math.min(46, byW, byH)));
    }

    function render() {
      levelEl.textContent = level;
      undoBtn.disabled = !history.length || !undos;
      undoBtn.textContent = '↶ Undo (' + undos + ')';
      addBtn.disabled = extraUsed;
      const size = layout();
      board.innerHTML = '';
      const n = tubes.length;
      const rows = n > 7 ? 2 : 1;
      const perRow = Math.ceil(n / rows);
      board.style.maxWidth = (perRow * (size + 14 + 14)) + 'px';
      board.style.margin = '0 auto';
      tubes.forEach((t, i) => {
        const tube = el('div', 'tube' + (i === sel ? ' sel' : '') + (isDone(t) ? ' done' : ''));
        tube.style.width = size + 14 + 'px';
        tube.style.height = (size + 3) * CAP + size * 0.6 + 'px';
        const lifting = i === sel ? countTop(t) : 0;
        t.forEach((c, j) => {
          const b = el('div', 'ball' + (j >= t.length - lifting ? ' lift' : ''));
          b.style.width = b.style.height = size + 'px';
          b.style.background = COLORS[c];
          tube.appendChild(b);
        });
        tube.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(i, tube); });
        board.appendChild(tube);
      });
    }
    function countTop(t) {
      let k = 0;
      for (let j = t.length - 1; j >= 0 && t[j] === top(t); j--) k++;
      return k;
    }

    function tap(i, node) {
      if (sel === -1) {
        if (tubes[i].length && !isDone(tubes[i])) { sel = i; buzz(5); }
        render();
        return;
      }
      if (sel === i) { sel = -1; render(); return; }
      if (canMove(tubes, sel, i)) {
        history.push(tubes.map((t) => t.slice()));
        doMove(tubes, sel, i);
        sel = -1;
        buzz(10);
        save();
        render();
        if (isDone(tubes[i])) buzz(30);
        if (solved(tubes)) win();
      } else if (tubes[i].length && !isDone(tubes[i])) {
        sel = i; render();
      } else {
        node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake');
        sel = -1; setTimeout(render, 300);
      }
    }

    function win() {
      const beaten = level;
      store.set('pour:best', Math.max(store.get('pour:best', 0), beaten));
      toast(stage, 'Sorted!');
      store.set('pour:level', beaten + 1);
      store.del('pour:state');
      setTimeout(() => overlay(stage, {
        title: 'Level ' + beaten + ' complete', text: 'Moves: ' + history.length,
        buttons: [{ label: 'Next level', onClick: () => startLevel(beaten + 1) }],
      }), 700);
    }

    undoBtn.onclick = () => {
      if (!history.length || !undos) return;
      undos--;
      tubes = history.pop(); sel = -1; save(); render();
    };
    restartBtn.onclick = () => {
      tubes = initial.map((t) => t.slice());
      extraUsed = false; undos = UNDOS; history = []; sel = -1; save(); render();
    };
    addBtn.onclick = () => {
      if (extraUsed) return;
      extraUsed = true;
      history.push(tubes.map((t) => t.slice()));
      tubes.push([]);
      sel = -1; save(); render();
    };

    if (saved && saved.level === level && saved.tubes) {
      tubes = saved.tubes; initial = saved.initial; extraUsed = saved.extraUsed; undos = saved.undos ?? UNDOS;
      render();
    } else startLevel(level);

    const ro = new ResizeObserver(() => render());
    ro.observe(board);
    return () => ro.disconnect();
  }

  window.Arcade.register('pour', {
    title: 'Pour',
    mount,
    bestLabel: () => { const l = store.get('pour:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
