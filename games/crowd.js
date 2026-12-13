// Crowd — run forward, steer through gates to grow your crowd, beat the boss at the end.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const ROAD = 3;         // road spans x in [-ROAD, ROAD]
  const SPEED = 16;       // units per second
  const GAP = 26;         // distance between gate rows
  const CAM_BACK = 7;     // camera distance behind the crowd
  const MAX_DRAWN = 150;

  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const apply = (n, op) => Math.max(0, op.t === '+' ? n + op.v : op.t === '-' ? n - op.v : op.t === 'x' ? n * op.v : Math.floor(n / op.v));
  const good = (op) => op.t === '+' || op.t === 'x';
  const label = (op) => (op.t === '+' ? '+' : op.t === '-' ? '−' : op.t === 'x' ? '×' : '÷') + op.v;

  function generate(level) {
    const rows = Math.min(8 + level, 16);
    const track = { gates: [], enemies: [], finish: 0, boss: 0 };
    let best = 1; // count if the player always picks the better gate and dodges everything
    for (let i = 0; i < rows; i++) {
      const z = 30 + i * GAP;
      const mkGood = () => (Math.random() < 0.28 && best >= 4 ? { t: 'x', v: Math.random() < 0.2 ? 3 : 2 } : { t: '+', v: ri(3, 6 + level + i * 2) });
      const mkBad = () => (Math.random() < 0.4 && best >= 6 ? { t: '÷', v: 2 } : { t: '-', v: ri(5, 10 + level * 3 + i * 3) });
      const r = Math.random();
      const pair = i === 0 ? [mkGood(), mkGood()] : r < 0.2 ? [mkBad(), mkBad()] : r < 0.85 ? [mkGood(), mkBad()] : [mkGood(), mkGood()];
      if (Math.random() < 0.5) pair.reverse();
      track.gates.push({ z, ops: pair, used: -1 });
      best = Math.max(apply(best, pair[0]), apply(best, pair[1]));
      if (i >= 1 && i < rows - 1 && Math.random() < 0.85) {
        const full = Math.random() < 0.35;
        const n = Math.max(2, Math.round(best * (full ? 0.22 : 0.45) * (0.7 + Math.random() * 0.6)));
        track.enemies.push({ z: z + GAP / 2, x: full ? 0 : (Math.random() < 0.5 ? -1.6 : 1.6), n, alive: true, full });
        if (full) best = Math.max(1, best - n);
      }
    }
    track.finish = 30 + rows * GAP + 10;
    track.boss = Math.max(8, Math.round(best * (0.68 + Math.min(level, 10) * 0.02)));
    return track;
  }

  function mount(stage, { barRight }) {
    let level = store.get('crowd:level', 1);
    let track, count, cx, cz, mode, particles, hits, raf = 0, last = 0, flash = 0;

    const canvas = el('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;border-radius:18px;';
    stage.appendChild(canvas);
    const lvl = el('div', 'icon-btn small', '');
    lvl.style.cssText += 'width:auto;padding:0 12px;font-weight:700;';
    barRight.appendChild(lvl);
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, FOCAL = 0, HOR = 0, CAMH = 0;

    function reset(newTrack) {
      if (newTrack || !track) track = generate(level);
      else { track.gates.forEach((g) => (g.used = -1)); track.enemies.forEach((e) => (e.alive = true)); }
      count = 1; cx = 0; cz = 0; mode = 'ready'; particles = []; hits = [];
      lvl.textContent = 'Lv ' + level;
    }

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      FOCAL = W * 0.95;
      HOR = H * 0.2;
      CAMH = (H * 0.6) / (FOCAL / CAM_BACK);
    }
    // world -> screen. y is height above the ground.
    function proj(x, z, y = 0) {
      const d = z - (cz - CAM_BACK);
      if (d < 0.3) return null;
      const s = FOCAL / d;
      return { x: W / 2 + x * s, y: HOR + (CAMH - y) * s, s, d };
    }

    // ---------- update ----------
    function crowdRadius() { return 0.17 * Math.sqrt(Math.min(count, MAX_DRAWN)) + 0.25; }
    function update(dt) {
      if (mode !== 'run') return;
      cz += SPEED * dt;
      for (const g of track.gates) {
        if (g.used === -1 && cz >= g.z) {
          const side = cx < 0 ? 0 : 1;
          g.used = side;
          const before = count;
          count = apply(count, g.ops[side]);
          hits.push({ text: label(g.ops[side]), good: good(g.ops[side]), t: 0 });
          buzz(good(g.ops[side]) ? 10 : 35);
          if (count <= 0) return lose();
          if (count < before) flash = 0.25;
        }
      }
      const R = crowdRadius();
      for (const e of track.enemies) {
        if (!e.alive) continue;
        const er = e.full ? ROAD : 0.2 * Math.sqrt(e.n) + 0.35;
        if (cz >= e.z - er * 0.6 && cz < e.z + er && Math.abs(cx - e.x) < R * 0.7 + er) {
          e.alive = false;
          const lost = Math.min(count, e.n);
          count -= lost;
          burst(e.x, e.z, '#ff5e7a', Math.min(30, 6 + lost));
          hits.push({ text: '−' + lost, good: false, t: 0 });
          flash = 0.3; buzz(50);
          if (count <= 0) return lose();
        }
      }
      if (cz >= track.finish - 2) battle();
    }
    function burst(x, z, color, n) {
      const p = proj(x, z, 0.5);
      if (!p) return;
      for (let i = 0; i < n; i++) particles.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 320, vy: -Math.random() * 320, t: 0, color });
    }
    function battle() {
      mode = 'end';
      const won = count > track.boss;
      burst(0, track.finish, won ? '#ff5e7a' : '#4fb4ff', 40);
      buzz(won ? 40 : 80);
      const left = count - track.boss;
      if (won) {
        store.set('crowd:level', level + 1);
        const best = store.get('crowd:best', 0);
        if (left > best) store.set('crowd:best', left);
        toast(stage, 'Victory!');
        setTimeout(() => overlay(stage, {
          title: 'Level ' + level + ' cleared', big: left, text: 'survivors' + (left > best ? ' · 🏆 new record' : ''),
          buttons: [{ label: 'Next level', onClick: () => { level++; reset(true); } }],
        }), 900);
      } else {
        setTimeout(() => overlay(stage, {
          title: 'Defeated', text: 'The boss had ' + track.boss + ', you had ' + count + '. Pick better gates!',
          buttons: [{ label: 'Try again', onClick: () => reset(false) }, { label: 'New track', alt: true, onClick: () => reset(true) }],
        }), 700);
      }
    }
    function lose() {
      mode = 'end';
      setTimeout(() => overlay(stage, {
        title: 'Wiped out!', text: 'Your crowd ran out of people.',
        buttons: [{ label: 'Try again', onClick: () => reset(false) }, { label: 'New track', alt: true, onClick: () => reset(true) }],
      }), 500);
    }

    // ---------- draw ----------
    function figure(x, z, color, scale, phase, t) {
      const p = proj(x, z);
      if (!p || p.d > 140) return;
      const s = p.s * scale;
      const bob = mode === 'run' ? Math.abs(Math.sin(t * 12 + phase)) * 0.08 * s : 0;
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 0.2 * s, 0.06 * s, 0, 0, 7); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.ellipse(p.x, p.y - 0.36 * s - bob, 0.15 * s, 0.25 * s, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y - 0.72 * s - bob, 0.13 * s, 0, 7); ctx.fill();
    }
    function bubble(x, z, y, text, bg) {
      const p = proj(x, z, y);
      if (!p || p.d > 55) return;
      const fs = Math.max(13, Math.min(26, p.s * 0.5));
      ctx.font = `800 ${fs}px -apple-system, system-ui, sans-serif`;
      const w = ctx.measureText(text).width + fs;
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - fs, w, fs * 1.5, fs * 0.5); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, p.x, p.y - fs * 0.25);
    }
    function quad(pts, fill) {
      ctx.fillStyle = fill; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath(); ctx.fill();
    }

    function draw(t) {
      // sky and grass
      const sky = ctx.createLinearGradient(0, 0, 0, HOR);
      sky.addColorStop(0, '#6b8cff'); sky.addColorStop(1, '#c7d6ff');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HOR + 1);
      ctx.fillStyle = '#5fbf6a'; ctx.fillRect(0, HOR, W, H - HOR);
      // road
      const zNear = cz - CAM_BACK + 0.5, zFar = cz + 160;
      const a = proj(-ROAD, zNear), b = proj(ROAD, zNear), c = proj(ROAD, zFar), d = proj(-ROAD, zFar);
      quad([a, b, c, d], '#8c8aa3');
      quad([proj(-ROAD - 0.25, zNear), a, d, proj(-ROAD - 0.25, zFar)], '#e8e6f2');
      quad([b, proj(ROAD + 0.25, zNear), proj(ROAD + 0.25, zFar), c], '#e8e6f2');
      // centre dashes
      for (let z = Math.floor(zNear / 6) * 6; z < zFar; z += 6) {
        if (z < zNear) continue;
        quad([proj(-0.08, z), proj(0.08, z), proj(0.08, z + 2.5), proj(-0.08, z + 2.5)], 'rgba(255,255,255,.7)');
      }
      // finish line
      const fz = track.finish - 2;
      if (fz > zNear) {
        for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) {
          const x0 = -ROAD + (i * 2 * ROAD) / 12, z0 = fz + j * 0.5;
          quad([proj(x0, z0), proj(x0 + ROAD / 6, z0), proj(x0 + ROAD / 6, z0 + 0.5), proj(x0, z0 + 0.5)], (i + j) % 2 ? '#222' : '#fff');
        }
      }

      // depth-sorted objects
      const items = [];
      track.gates.forEach((g) => { if (g.z > zNear && g.z < zFar) items.push({ z: g.z, draw: () => drawGate(g) }); });
      track.enemies.forEach((e) => {
        if (!e.alive || e.z < zNear || e.z > zFar) return;
        const m = Math.min(e.n, 80);
        for (let i = 0; i < m; i++) {
          const r = (e.full ? 0.3 : 0.2) * Math.sqrt(i + 0.5), ang = i * 2.39996;
          const ex = e.full ? (((i * 0.618) % 1) * 2 - 1) * (ROAD - 0.3) : e.x + r * Math.cos(ang);
          const ez = e.full ? e.z + ((i * 0.37) % 1) * 1.2 : e.z + r * Math.sin(ang) * 0.8;
          items.push({ z: ez, draw: () => figure(ex, ez, '#ff5e7a', 1, i, t) });
        }
        items.push({ z: e.z - 1000, draw: () => bubble(e.x, e.z, 1.6, String(e.n), '#d6304d') });
      });
      if (track.finish < zFar) {
        items.push({ z: track.finish + 1, draw: () => figure(0, track.finish + 1, '#c2203f', 3.2, 0, 0) });
        items.push({ z: -1001, draw: () => bubble(0, track.finish + 1, 3.6, 'BOSS ' + track.boss, '#8a1630') });
      }
      const m = Math.min(count, MAX_DRAWN);
      for (let i = 0; i < m; i++) {
        const r = 0.17 * Math.sqrt(i + 0.5), ang = i * 2.39996;
        const fx = Math.max(-ROAD + 0.15, Math.min(ROAD - 0.15, cx + r * Math.cos(ang)));
        const fzz = cz + r * Math.sin(ang) * 0.8;
        items.push({ z: fzz, draw: () => figure(fx, fzz, '#3f9dff', 1, i, t) });
      }
      if (mode !== 'end' || count > 0) items.push({ z: -1002, draw: () => bubble(cx, cz, 1.5 + crowdRadius() * 0.4, String(count), '#1f6fd6') });
      items.sort((p, q) => {
        const pz = p.z < -900 ? -1 : p.z, qz = q.z < -900 ? -1 : q.z; // labels go on top
        if (pz === -1 || qz === -1) return pz === -1 ? 1 : -1;
        return qz - pz;
      });
      items.forEach((it) => it.draw());

      // particles
      particles = particles.filter((p) => p.t < 0.8);
      particles.forEach((p) => {
        ctx.globalAlpha = 1 - p.t / 0.8; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x + p.vx * p.t, p.y + p.vy * p.t + 500 * p.t * p.t, 4, 0, 7); ctx.fill();
      });
      ctx.globalAlpha = 1;
      // gate pop-ups
      hits = hits.filter((h) => h.t < 0.9);
      hits.forEach((h) => {
        ctx.globalAlpha = 1 - h.t / 0.9;
        ctx.font = '900 34px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = h.good ? '#ffffff' : '#ffdde3';
        ctx.strokeStyle = h.good ? '#1f6fd6' : '#b0213b'; ctx.lineWidth = 6;
        ctx.strokeText(h.text, W / 2, H * 0.45 - h.t * 60); ctx.fillText(h.text, W / 2, H * 0.45 - h.t * 60);
      });
      ctx.globalAlpha = 1;
      if (flash > 0) { ctx.fillStyle = `rgba(255,40,70,${flash})`; ctx.fillRect(0, 0, W, H); }
      if (mode === 'ready') {
        ctx.fillStyle = 'rgba(20,18,31,.55)'; ctx.beginPath(); ctx.roundRect(W / 2 - 130, H * 0.42 - 34, 260, 68, 20); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '800 22px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('Drag to run  👆', W / 2, H * 0.42);
      }
    }
    function drawGate(g) {
      g.ops.forEach((op, side) => {
        const x0 = side === 0 ? -ROAD : 0.05, x1 = side === 0 ? -0.05 : ROAD;
        const used = g.used !== -1;
        const col = good(op) ? (used ? 'rgba(80,160,255,.15)' : 'rgba(60,150,255,.55)') : (used ? 'rgba(255,80,110,.15)' : 'rgba(255,70,100,.55)');
        const p0 = proj(x0, g.z), p1 = proj(x1, g.z), p2 = proj(x1, g.z, 2.2), p3 = proj(x0, g.z, 2.2);
        if (!p0) return;
        quad([p0, p1, p2, p3], col);
        ctx.fillStyle = good(op) ? '#1f6fd6' : '#b0213b';
        const pw = Math.max(2, p0.s * 0.12);
        ctx.fillRect(p0.x - pw / 2, p3.y, pw, p0.y - p3.y); ctx.fillRect(p1.x - pw / 2, p2.y, pw, p1.y - p2.y);
        ctx.fillRect(p3.x, p3.y - pw, p2.x - p3.x, pw);
        if (!used || g.used !== side) {
          const fs = Math.max(10, p0.s * 0.9);
          ctx.font = `900 ${fs}px -apple-system, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff'; ctx.globalAlpha = used ? 0.35 : 1;
          ctx.fillText(label(op), (p0.x + p1.x) / 2, (p0.y + p3.y) / 2);
          ctx.globalAlpha = 1;
        }
      });
    }

    function loop(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      update(dt);
      particles.forEach((p) => (p.t += dt));
      hits.forEach((h) => (h.t += dt));
      flash = Math.max(0, flash - dt);
      if (W && H) draw(now / 1000);
      raf = requestAnimationFrame(loop);
    }

    // ---------- input ----------
    let px = null;
    canvas.addEventListener('pointerdown', (e) => {
      px = e.clientX;
      canvas.setPointerCapture(e.pointerId);
      if (mode === 'ready') mode = 'run';
    });
    canvas.addEventListener('pointermove', (e) => {
      if (px === null || mode === 'end') return;
      cx += ((e.clientX - px) / (W * 0.8)) * (2 * ROAD) * 1.15;
      cx = Math.max(-ROAD + 0.3, Math.min(ROAD - 0.3, cx));
      px = e.clientX;
    });
    const up = () => { px = null; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    reset(true);
    resize();
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }

  window.Arcade.register('crowd', {
    title: 'Crowd Run',
    mount,
    bestLabel: () => { const l = store.get('crowd:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
