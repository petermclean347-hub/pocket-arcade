// Pour — sort coloured balls so every tube holds a single colour.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const CAP = 4;
  const COLORS = ['#ff2e4d', '#ffd21f', '#2ed36b', '#2a8cff', '#9a4dff', '#ff8a1f',
    '#19d3c5', '#ff5fc4', '#9be22d', '#f2f0ff', '#6b6f85', '#a0612b'];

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

    let busy = false, unit = 30, tubeW = 44;
    function layout() {
      const n = tubes.length;
      const W = board.clientWidth || stage.clientWidth, H = board.clientHeight || stage.clientHeight * 0.7;
      const rows = n > 7 ? 2 : 1;
      const perRow = Math.ceil(n / rows);
      tubeW = Math.max(26, Math.min(56, (W - (perRow - 1) * 14) / perRow - 4));
      unit = Math.max(18, Math.min(46, ((H - (rows - 1) * 34 - 30) / rows - 24) / CAP));
    }

    // Draw the liquid inside one tube: same colours next to each other merge into one band
    function fillTube(node, t, lift) {
      const liquid = node.querySelector('.liquid');
      liquid.innerHTML = '';
      for (let j = 0; j < t.length;) {
        let k = j; while (k < t.length && t[k] === t[j]) k++;
        const band = el('div', 'band');
        band.style.height = (k - j) * unit + 'px';
        band.style.setProperty('--c', COLORS[t[j]]);
        if (k === t.length) band.classList.add('surface');
        liquid.appendChild(band);
        j = k;
      }
      node.classList.toggle('done', isDone(t));
      node.classList.toggle('sel', !!lift);
    }

    function render() {
      levelEl.textContent = level;
      undoBtn.disabled = !history.length || !undos;
      undoBtn.textContent = '↶ Undo (' + undos + ')';
      addBtn.disabled = extraUsed;
      layout();
      board.innerHTML = '';
      const n = tubes.length;
      const rows = n > 7 ? 2 : 1;
      const perRow = Math.ceil(n / rows);
      board.style.maxWidth = perRow * (tubeW + 16) + 'px';
      board.style.margin = '0 auto';
      board.style.rowGap = '34px';
      tubes.forEach((t, i) => {
        const tube = el('div', 'tube', '<div class="liquid"></div><i class="glare"></i>');
        tube.style.width = tubeW + 'px';
        tube.style.height = unit * CAP + 22 + 'px';
        fillTube(tube, t, i === sel);
        tube.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(i); });
        board.appendChild(tube);
      });
    }
    const tubeEl = (i) => board.children[i];

    function tap(i) {
      if (busy) return;
      if (sel === -1) {
        if (tubes[i].length && !isDone(tubes[i])) { sel = i; buzz(5); fillTube(tubeEl(i), tubes[i], true); }
        return;
      }
      const from = sel;
      if (from === i) { sel = -1; fillTube(tubeEl(i), tubes[i], false); return; }
      if (canMove(tubes, from, i)) {
        history.push(tubes.map((t) => t.slice()));
        sel = -1;
        pour(from, i);
      } else if (tubes[i].length && !isDone(tubes[i])) {
        fillTube(tubeEl(from), tubes[from], false);
        sel = i; fillTube(tubeEl(i), tubes[i], true);
      } else {
        const node = tubeEl(i);
        node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake');
        fillTube(tubeEl(from), tubes[from], false); sel = -1;
      }
    }

    // Animate: lift the source tube over the target, tilt it, pour a stream, put it back
    function pour(a, b) {
      busy = true;
      const src = tubeEl(a), dst = tubeEl(b);
      const rs = src.getBoundingClientRect(), rd = dst.getBoundingClientRect();
      const left = rd.left < rs.left;
      // tip from the mouth: pivot at the top, mouth ends up just beside the target's opening
      const dx = rd.left - rs.left + (left ? rd.width * 0.45 : -rd.width * 0.45);
      const dy = rd.top - rs.top - 26;
      src.classList.remove('sel');
      src.style.zIndex = 20;
      src.style.transformOrigin = '50% 0';
      src.style.transition = 'transform .28s ease-in-out';
      src.style.transform = `translate(${dx}px, ${dy}px) rotate(${left ? -75 : 75}deg)`;
      const color = COLORS[top(tubes[a])];
      setTimeout(() => {
        const stream = el('div', 'stream');
        const br = board.getBoundingClientRect();
        stream.style.background = color;
        stream.style.left = rd.left - br.left + rd.width / 2 - 3 + 'px';
        stream.style.top = rd.top - br.top - 20 + 'px';
        stream.style.height = rd.height - 8 + 'px';
        board.appendChild(stream);
        doMove(tubes, a, b);
        fillTube(src, tubes[a], false);
        fillTube(dst, tubes[b], false);
        buzz(10);
        setTimeout(() => {
          stream.remove();
          src.style.transform = '';
          setTimeout(() => {
            src.style.zIndex = ''; src.style.transition = ''; src.style.transformOrigin = '';
            busy = false;
            save();
            undoBtn.disabled = !history.length || !undos;
            if (isDone(tubes[b])) { buzz(30); dst.classList.add('pop'); }
            if (solved(tubes)) win();
          }, 280);
        }, 320);
      }, 300);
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
      if (busy || !history.length || !undos) return;
      undos--;
      tubes = history.pop(); sel = -1; save(); render();
    };
    restartBtn.onclick = () => {
      if (busy) return;
      tubes = initial.map((t) => t.slice());
      extraUsed = false; undos = UNDOS; history = []; sel = -1; save(); render();
    };
    addBtn.onclick = () => {
      if (busy || extraUsed) return;
      extraUsed = true;
      history.push(tubes.map((t) => t.slice()));
      tubes.push([]);
      sel = -1; save(); render();
    };

    if (saved && saved.level === level && saved.tubes) {
      tubes = saved.tubes; initial = saved.initial; extraUsed = saved.extraUsed; undos = saved.undos ?? UNDOS;
      render();
    } else startLevel(level);

    const ro = new ResizeObserver(() => { if (!busy) render(); });
    ro.observe(board);
    return () => ro.disconnect();
  }

  window.Arcade.register('pour', {
    title: 'Pour',
    mount,
    bestLabel: () => { const l = store.get('pour:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
