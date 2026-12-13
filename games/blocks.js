// Blocks — drag pieces onto an 8x8 board; full rows/columns clear.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const N = 8;
  const COLORS = ['#ff5a3c', '#ffc21a', '#38d66b', '#2fa8ff', '#8f5bff', '#ff3d8f', '#18d4c8'];
  // Lighten (amt > 0) or darken (amt < 0) a hex colour
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.round(amt > 0 ? c + (255 - c) * amt : c * (1 + amt));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }
  const SHAPES = [
    [[0,0]],
    [[0,0],[0,1]], [[0,0],[1,0]],
    [[0,0],[0,1],[0,2]], [[0,0],[1,0],[2,0]],
    [[0,0],[0,1],[0,2],[0,3]], [[0,0],[1,0],[2,0],[3,0]],
    [[0,0],[0,1],[0,2],[0,3],[0,4]], [[0,0],[1,0],[2,0],[3,0],[4,0]],
    [[0,0],[0,1],[1,0],[1,1]],
    [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]],
    [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], [[0,0],[0,1],[1,0],[1,1],[2,0],[2,1]],
    [[0,0],[1,0],[1,1]], [[0,0],[0,1],[1,0]], [[0,0],[0,1],[1,1]], [[0,1],[1,0],[1,1]],
    [[0,0],[1,0],[2,0],[2,1]], [[0,0],[0,1],[0,2],[1,0]], [[0,0],[0,1],[1,1],[2,1]], [[0,2],[1,0],[1,1],[1,2]],
    [[0,1],[1,1],[2,1],[2,0]], [[0,0],[1,0],[1,1],[1,2]], [[0,0],[0,1],[1,0],[2,0]], [[0,0],[0,1],[0,2],[1,2]],
    [[0,0],[0,1],[0,2],[1,1]], [[0,1],[1,0],[1,1],[2,1]], [[0,1],[1,0],[1,1],[1,2]], [[0,0],[1,0],[1,1],[2,0]],
    [[0,0],[0,1],[1,1],[1,2]], [[0,1],[0,2],[1,0],[1,1]], [[0,0],[1,0],[1,1],[2,1]], [[0,1],[1,0],[1,1],[2,0]],
    [[0,0],[1,0],[2,0],[2,1],[2,2]], [[0,0],[0,1],[0,2],[1,2],[2,2]],
  ];
  // Smaller pieces appear a bit more often
  const WEIGHTS = SHAPES.map((s) => (s.length <= 2 ? 1 : s.length <= 4 ? 4 : s.length === 9 ? 2 : 3));
  const TOTAL_W = WEIGHTS.reduce((a, b) => a + b, 0);

  function randomShape() {
    let r = Math.random() * TOTAL_W;
    for (let i = 0; i < SHAPES.length; i++) { r -= WEIGHTS[i]; if (r < 0) return i; }
    return 0;
  }
  const dims = (shape) => ({
    h: Math.max(...shape.map((p) => p[0])) + 1,
    w: Math.max(...shape.map((p) => p[1])) + 1,
  });

  function mount(stage, { barRight }) {
    let state = store.get('blocks:state', null);
    let best = store.get('blocks:best', 0);
    let over = false;

    const wrap = el('div');
    wrap.style.cssText = 'height:100%;display:flex;flex-direction:column;border-radius:20px;background:linear-gradient(#4a6cf7,#2a3fb8 60%,#1f2f8f);';
    const hud = el('div', 'hud', '<div><small>Score</small><b id="b-score">0</b></div><div><small>Best</small><b id="b-best">0</b></div>');
    const canvas = el('canvas');
    canvas.style.cssText = 'flex:1;min-height:0;width:100%;touch-action:none;display:block;';
    wrap.append(hud, canvas);
    stage.appendChild(wrap);
    const scoreEl = hud.querySelector('#b-score'), bestEl = hud.querySelector('#b-best');

    const restartBtn = el('button', 'icon-btn small', '↻');
    restartBtn.onclick = () => overlay(stage, {
      title: 'Restart?', text: 'Your current game will be lost.',
      buttons: [{ label: 'Restart', onClick: newGame }, { label: 'Cancel', alt: true }],
    });
    barRight.appendChild(restartBtn);

    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, cell = 0, bx = 0, by = 0, trayY = 0, trayH = 0;
    let drag = null; // { i, x, y }
    let effects = []; // { r, c, color, t0 }
    let raf = 0;

    function newGame() {
      state = { board: Array.from({ length: N }, () => Array(N).fill(-1)), tray: [], score: 0, combo: 0 };
      fillTray();
      over = false;
      save();
      updateHud();
    }
    function save() { store.set('blocks:state', state); }
    function updateHud() {
      scoreEl.textContent = state.score;
      if (state.score > best) { best = state.score; store.set('blocks:best', best); }
      bestEl.textContent = best;
    }

    function fits(board, shape, r, c) {
      for (const [dr, dc] of shape) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N || board[rr][cc] !== -1) return false;
      }
      return true;
    }
    function fitsAnywhere(shape) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (fits(state.board, shape, r, c)) return true;
      return false;
    }
    function fillTray() {
      // Pieces are dealt at random: no help when the board is crowded
      let set;
      set = [0, 1, 2].map(() => ({ s: randomShape(), color: Math.floor(Math.random() * COLORS.length) }));
      state.tray = set;
    }
    function linesIfPlaced(shape, r, c) {
      const b = state.board.map((row) => row.slice());
      for (const [dr, dc] of shape) b[r + dr][c + dc] = 0;
      const rows = [], cols = [];
      for (let i = 0; i < N; i++) {
        if (b[i].every((v) => v !== -1)) rows.push(i);
        if (b.every((row) => row[i] !== -1)) cols.push(i);
      }
      return { rows, cols };
    }

    function place(i, r, c) {
      const p = state.tray[i];
      const shape = SHAPES[p.s];
      const { rows, cols } = linesIfPlaced(shape, r, c);
      for (const [dr, dc] of shape) state.board[r + dr][c + dc] = p.color;
      state.tray[i] = null;
      let gained = shape.length;
      const lines = rows.length + cols.length;
      if (lines) {
        state.combo += 1;
        const now = performance.now();
        const cleared = new Set();
        rows.forEach((rr) => { for (let cc = 0; cc < N; cc++) cleared.add(rr * N + cc); });
        cols.forEach((cc) => { for (let rr = 0; rr < N; rr++) cleared.add(rr * N + cc); });
        cleared.forEach((k) => {
          const rr = Math.floor(k / N), cc = k % N;
          effects.push({ r: rr, c: cc, color: state.board[rr][cc], t0: now + (Math.abs(rr - r) + Math.abs(cc - c)) * 18 });
          state.board[rr][cc] = -1;
        });
        const bonus = 10 * lines * lines * state.combo;
        gained += bonus;
        const words = ['', 'Nice!', 'Great!', 'Amazing!', 'Incredible!', 'Unreal!'];
        toast(stage, (state.combo > 1 ? 'Combo x' + state.combo + '  ' : '') + (words[Math.min(lines, 5)]) + ' +' + bonus);
        buzz(25);
        if (state.board.every((row) => row.every((v) => v === -1))) {
          state.score += 300;
          setTimeout(() => toast(stage, 'Board clear! +300'), 500);
        }
      } else {
        state.combo = 0;
        buzz(8);
      }
      state.score += gained;
      if (state.tray.every((t) => t === null)) fillTray();
      updateHud();
      save();
      if (!state.tray.some((t) => t && fitsAnywhere(SHAPES[t.s]))) gameOver();
    }

    function gameOver() {
      over = true;
      const final = state.score;
      const isBest = final >= best && final > 0;
      store.del('blocks:state');
      setTimeout(() => overlay(stage, {
        title: 'No more moves', big: final, text: isBest ? '🏆 New best score!' : 'Best: ' + best,
        buttons: [{ label: 'Play again', onClick: newGame }],
      }), 500);
    }

    // ---------- layout & drawing ----------
    function resize() {
      const dpr = window.devicePixelRatio || 1;
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cell = Math.floor(Math.min((W - 8) / N, (H * 0.66 - 10) / N));
      bx = Math.round((W - cell * N) / 2);
      by = 10;
      trayY = by + cell * N + 14;
      trayH = H - trayY;
    }

    function rrect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    // Bevelled "gem" block: light top/left edges, dark bottom/right, glossy face
    function drawBlock(x, y, s, color, alpha) {
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      const g = Math.max(1, s * 0.03), b = s * 0.14;
      const x0 = x + g, y0 = y + g, x1 = x + s - g, y1 = y + s - g;
      const tri = (pts, fill) => { ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
      tri([[x0, y0], [x1, y0], [x1 - b, y0 + b], [x0 + b, y0 + b]], shade(color, 0.45));   // top
      tri([[x0, y0], [x0 + b, y0 + b], [x0 + b, y1 - b], [x0, y1]], shade(color, 0.2));    // left
      tri([[x1, y0], [x1, y1], [x1 - b, y1 - b], [x1 - b, y0 + b]], shade(color, -0.25));  // right
      tri([[x0, y1], [x0 + b, y1 - b], [x1 - b, y1 - b], [x1, y1]], shade(color, -0.42));  // bottom
      const face = ctx.createLinearGradient(x0, y0 + b, x0, y1 - b);
      face.addColorStop(0, shade(color, 0.12)); face.addColorStop(1, shade(color, -0.1));
      ctx.fillStyle = face; ctx.fillRect(x0 + b, y0 + b, x1 - x0 - 2 * b, y1 - y0 - 2 * b);
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.ellipse(x0 + b + s * 0.16, y0 + b + s * 0.14, s * 0.09, s * 0.05, -0.6, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
    function drawPiece(p, x, y, s, alpha) {
      for (const [dr, dc] of SHAPES[p.s]) drawBlock(x + dc * s, y + dr * s, s, COLORS[p.color], alpha);
    }
    function dragTarget() {
      if (!drag) return null;
      const p = state.tray[drag.i];
      const { w, h } = dims(SHAPES[p.s]);
      const x = drag.x - (w * cell) / 2;
      const y = drag.y - (h * cell) - cell * 1.1;
      const c = Math.round((x - bx) / cell), r = Math.round((y - by) / cell);
      return { p, x, y, r, c, ok: fits(state.board, SHAPES[p.s], r, c) };
    }
    function slotCenter(i) { return { x: (W / 3) * (i + 0.5), y: trayY + trayH / 2 }; }
    const trayScale = () => Math.min(cell * 0.62, (trayH - 16) / 4, (W / 3 - 12) / 4);

    function draw() {
      ctx.clearRect(0, 0, W, H);
      // board
      rrect(bx - 6, by - 6, cell * N + 12, cell * N + 12, 16);
      ctx.fillStyle = '#16205c'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.stroke();
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const v = state.board[r][c];
        if (v === -1) {
          rrect(bx + c * cell + 2, by + r * cell + 2, cell - 4, cell - 4, cell * 0.16);
          ctx.fillStyle = '#1e2b75'; ctx.fill();
        } else drawBlock(bx + c * cell, by + r * cell, cell, COLORS[v]);
      }
      // ghost + line preview
      const t = dragTarget();
      if (t && t.ok) {
        const shape = SHAPES[t.p.s];
        const { rows, cols } = linesIfPlaced(shape, t.r, t.c);
        const col = COLORS[t.p.color];
        rows.forEach((rr) => { for (let cc = 0; cc < N; cc++) if (state.board[rr][cc] !== -1) drawBlock(bx + cc * cell, by + rr * cell, cell, col); });
        cols.forEach((cc) => { for (let rr = 0; rr < N; rr++) if (state.board[rr][cc] !== -1) drawBlock(bx + cc * cell, by + rr * cell, cell, col); });
        for (const [dr, dc] of shape) drawBlock(bx + (t.c + dc) * cell, by + (t.r + dr) * cell, cell, col, 0.4);
      }
      // clear effects
      const now = performance.now();
      effects = effects.filter((e) => now - e.t0 < 350);
      effects.forEach((e) => {
        const k = Math.max(0, (now - e.t0) / 350);
        const s = cell * (1 - k * 0.6);
        const ex = bx + e.c * cell + (cell - s) / 2, ey = by + e.r * cell + (cell - s) / 2;
        drawBlock(ex, ey, s, COLORS[e.color], 1 - k);
        if (k < 0.4) { ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - k / 0.4)})`; rrect(ex, ey, s, s, s * 0.15); ctx.fill(); }
        // sparkle
        const sx = bx + e.c * cell + cell / 2, sy = by + e.r * cell + cell / 2 - k * cell * 0.8, sz = cell * 0.35 * (1 - k);
        ctx.fillStyle = `rgba(255,250,200,${1 - k})`;
        ctx.beginPath(); ctx.moveTo(sx, sy - sz); ctx.quadraticCurveTo(sx, sy, sx + sz, sy); ctx.quadraticCurveTo(sx, sy, sx, sy + sz);
        ctx.quadraticCurveTo(sx, sy, sx - sz, sy); ctx.quadraticCurveTo(sx, sy, sx, sy - sz); ctx.fill();
      });
      // tray
      const ts = trayScale();
      state.tray.forEach((p, i) => {
        if (!p || (drag && drag.i === i)) return;
        const { w, h } = dims(SHAPES[p.s]);
        const { x, y } = slotCenter(i);
        drawPiece(p, x - (w * ts) / 2, y - (h * ts) / 2, ts, fitsAnywhere(SHAPES[p.s]) ? 1 : 0.3);
      });
      // dragged piece
      if (t) drawPiece(t.p, t.x, t.y, cell, 0.95);
    }
    function loop() { draw(); raf = requestAnimationFrame(loop); }

    // ---------- input ----------
    canvas.addEventListener('pointerdown', (e) => {
      if (over) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (y < trayY - 10) return;
      const i = Math.min(2, Math.max(0, Math.floor(x / (W / 3))));
      if (!state.tray[i]) return;
      drag = { i, x, y };
      canvas.setPointerCapture(e.pointerId);
      buzz(5);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const rect = canvas.getBoundingClientRect();
      drag.x = e.clientX - rect.left; drag.y = e.clientY - rect.top;
    });
    const end = () => {
      if (!drag) return;
      const t = dragTarget();
      const i = drag.i;
      drag = null;
      if (t && t.ok) place(i, t.r, t.c);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', () => { drag = null; });

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (!state || !state.board) newGame();
    updateHud();
    resize();
    loop();
    if (!state.tray.some((t) => t && fitsAnywhere(SHAPES[t.s]))) gameOver();

    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }

  window.Arcade.register('blocks', {
    title: 'Blocks',
    mount,
    bestLabel: () => { const b = store.get('blocks:best', 0); return b ? 'Best: ' + b : ''; },
  });
})();
