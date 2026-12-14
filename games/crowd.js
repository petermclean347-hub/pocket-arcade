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
  // Weapons you can run into on the track
  const WEAPONS = {
    blaster: { icon: '🔫', name: 'Blaster', secs: 5, color: '#ffd21f' },
    swords:  { icon: '⚔️', name: 'Swords', secs: 7, color: '#d9e4ff' },
    shield:  { icon: '🛡️', name: 'Shield', secs: 9, color: '#7fd3ff' },
  };
  const WEAPON_TYPES = Object.keys(WEAPONS);
  const label = (op) => (op.t === '+' ? '+' : op.t === '-' ? '−' : op.t === 'x' ? '×' : '÷') + op.v;

  function generate(level) {
    const rows = Math.min(8 + level, 16);
    const track = { gates: [], enemies: [], pickups: [], finish: 0, boss: 0 };
    let best = 1; // count if the player always picks the better gate and dodges everything
    for (let i = 0; i < rows; i++) {
      const z = 30 + i * GAP;
      const mkGood = () => (Math.random() < 0.28 && best >= 4 ? { t: 'x', v: Math.random() < 0.2 ? 3 : 2 } : { t: '+', v: ri(3, 6 + level + i * 2) });
      const mkBad = () => (Math.random() < 0.4 && best >= 6 ? { t: '÷', v: 2 } : { t: '-', v: ri(5, 10 + level * 3 + i * 3) });
      const r = Math.random();
      const pair = i === 0 ? [mkGood(), mkGood()] : r < 0.2 ? [mkBad(), mkBad()] : r < 0.85 ? [mkGood(), mkBad()] : [mkGood(), mkGood()];
      // never leave a row where even the better gate wipes most of the crowd out
      if (Math.max(apply(best, pair[0]), apply(best, pair[1])) < Math.max(3, best * 0.6)) pair[0] = mkGood();
      if (Math.random() < 0.5) pair.reverse();
      track.gates.push({ z, ops: pair, used: -1 });
      best = Math.max(apply(best, pair[0]), apply(best, pair[1]));
      if (i >= 1 && i < rows - 1 && Math.random() < 0.85) {
        const full = Math.random() < 0.35 && best > 6;
        let n = Math.max(2, Math.round(best * (full ? 0.22 : 0.45) * (0.7 + Math.random() * 0.6)));
        if (full) n = Math.min(n, best - 3); // a wall you can't dodge must never wipe out a well-played crowd
        track.enemies.push({ z: z + GAP / 2, x: full ? 0 : (Math.random() < 0.5 ? -1.6 : 1.6), n, n0: n, alive: true, full });
        if (full) best -= n;
      }
      // weapon pickups sit on one side, after the red group and before the next gates
      if (i >= 1 && i < rows - 1 && Math.random() < 0.5) {
        const type = WEAPON_TYPES[Math.floor(Math.random() * WEAPON_TYPES.length)];
        track.pickups.push({ z: z + GAP * 0.74, x: Math.random() < 0.5 ? -1.7 : 1.7, type, taken: false });
      }
    }
    track.finish = 30 + rows * GAP + 10;
    track.boss = Math.min(best - 1, Math.max(8, Math.round(best * (0.68 + Math.min(level, 10) * 0.02))));
    track.best = best;
    track.boss0 = track.boss;
    return track;
  }

  function mount(stage, { barRight }) {
    let level = store.get('crowd:level', 1);
    let bullets = [], weapon = null, fireT = 0; // weapon: { type, left }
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
      else { track.gates.forEach((g) => (g.used = -1)); track.enemies.forEach((e) => { e.alive = true; e.passed = false; e.n = e.n0; }); track.pickups.forEach((k) => (k.taken = false)); track.boss = track.boss0; }
      count = 1; cx = 0; cz = 0; mode = 'ready'; particles = []; hits = []; bullets = []; weapon = null; fireT = 0;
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
    const TOUCH = 0.32;           // how close two runners must be (sideways) to clash
    const MAX_ENEMY_DRAWN = 80;
    function crowdPos(i) {
      const r = 0.17 * Math.sqrt(i + 0.5), ang = i * 2.39996;
      return [Math.max(-ROAD + 0.15, Math.min(ROAD - 0.15, cx + r * Math.cos(ang))), cz + r * Math.sin(ang) * 0.8];
    }
    function enemyPos(e, i) {
      const r = e.full ? 0.3 * Math.sqrt(i + 0.5) : Math.min(1.2, 0.2 * Math.sqrt(i + 0.5)), ang = i * 2.39996;
      if (e.full) return [(((i * 0.618) % 1) * 2 - 1) * (ROAD - 0.3), e.z + ((i * 0.37) % 1) * 1.2];
      return [e.x + r * Math.cos(ang), e.z + r * Math.sin(ang) * 0.8];
    }
    function crowdRadius() { return 0.17 * Math.sqrt(Math.min(count, MAX_DRAWN)) + 0.25; }
    function update(dt) {
      if (mode !== 'run') return;
      cz += SPEED * dt;
      // weapon timer
      if (weapon) { weapon.left -= dt; if (weapon.left <= 0) weapon = null; }
      // pick up weapons you run through
      for (const k of track.pickups) {
        if (k.taken || cz < k.z) continue;
        if (cz > k.z + 2) { k.taken = true; continue; }
        if (Math.abs(cx - k.x) < crowdRadius() * 0.7 + 0.6) {
          k.taken = true;
          weapon = { type: k.type, left: WEAPONS[k.type].secs };
          hits.push({ text: WEAPONS[k.type].icon + ' ' + WEAPONS[k.type].name + '!', good: true, t: 0 });
          burst(k.x, k.z, WEAPONS[k.type].color, 18);
          buzz(25);
        }
      }
      // blaster: runners at the front keep firing ahead
      if (weapon && weapon.type === 'blaster') {
        fireT -= dt;
        const shooters = Math.min(count, 6);
        while (fireT <= 0) {
          fireT += 0.16 / shooters;
          const [bx0, bz0] = crowdPos(Math.floor(Math.random() * Math.min(count, MAX_DRAWN)));
          bullets.push({ x: bx0, z: bz0 + 0.3, life: 1.1 });
        }
      }
      for (const b of bullets) {
        b.z += 42 * dt; b.life -= dt;
        for (const e of track.enemies) {
          if (!e.alive || b.life <= 0 || Math.abs(b.z - e.z) > 1.3) continue;
          const theirs = Math.min(e.n, MAX_ENEMY_DRAWN);
          for (let i = 0; i < theirs; i++) {
            const [ex] = enemyPos(e, i);
            if (Math.abs(ex - b.x) < 0.28) {
              e.n -= 1; b.life = 0;
              burst(ex, e.z, '#ff3b55', 4);
              if (e.n <= 0) e.alive = false;
              break;
            }
          }
        }
        if (b.life > 0 && b.z >= track.finish && Math.abs(b.x) < 1 && track.boss > 1) {
          track.boss -= 1; b.life = 0; burst(0, track.finish + 1, '#ff3b55', 3);
        }
      }
      bullets = bullets.filter((b) => b.life > 0);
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
      for (const e of track.enemies) {
        if (!e.alive || e.passed || cz < e.z) continue;
        e.passed = true;
        // Only the runners that actually overlap the red group fight, one for one.
        const mine = Math.min(count, MAX_DRAWN), theirs = Math.min(e.n, MAX_ENEMY_DRAWN);
        const myX = [], theirX = [];
        for (let i = 0; i < mine; i++) myX.push(crowdPos(i)[0]);
        for (let i = 0; i < theirs; i++) theirX.push(enemyPos(e, i)[0]);
        const touching = (x, others) => others.some((o) => Math.abs(o - x) < TOUCH);
        const myHit = myX.filter((x) => touching(x, theirX)).length;
        const theirHit = theirX.filter((x) => touching(x, myX)).length;
        // each drawn figure stands for count/mine real people
        const myT = Math.round((myHit / mine) * count), theirT = Math.round((theirHit / theirs) * e.n);
        let kill = Math.min(myT, theirT), k = kill; // k = runners you lose
        if (weapon && weapon.type === 'swords') { kill = Math.min(theirT, myT * 2); k = Math.ceil(kill / 2); }
        if (weapon && weapon.type === 'shield' && kill > 0) {
          k = 0; weapon = null; // the shield soaks up this whole clash, then breaks
          hits.push({ text: '🛡️ Blocked!', good: true, t: 0 });
        }
        if (kill <= 0) continue;
        count -= k;
        e.n -= kill;
        if (e.n <= 0) e.alive = false;
        burst((cx + e.x) / 2, e.z, '#ff5e7a', Math.min(30, 6 + k));
        if (k > 0) { hits.push({ text: '−' + k, good: false, t: 0 }); flash = 0.3; buzz(50); }
        if (count <= 0) return lose();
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
      const power = weapon && weapon.type === 'swords' ? count * 2 : count;
      const won = power > track.boss;
      burst(0, track.finish, won ? '#ff5e7a' : '#4fb4ff', 40);
      buzz(won ? 40 : 80);
      const left = Math.max(1, Math.min(count, power - track.boss));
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
    // Running stick figure with swinging arms and legs
    function figure(x, z, color, scale, phase, t, crown, gear) {
      const p = proj(x, z);
      if (!p || p.d > 140) return;
      const s = p.s * scale;
      const running = mode === 'run';
      const sw = running ? Math.sin(t * 14 + phase) : 0;
      const bob = running ? Math.abs(Math.cos(t * 14 + phase)) * 0.05 * s : 0;
      const X = p.x, Y = p.y - bob;
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 0.22 * s, 0.07 * s, 0, 0, 7); ctx.fill();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const hipY = Y - 0.42 * s, neckY = Y - 0.78 * s;
      const limb = (x1, y1, x2, y2, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
      const dark = color === '#2f8bff' ? '#1a5fc4' : color === '#ff3b55' ? '#b8172f' : '#7a0f22';
      const w = Math.max(1.5, 0.11 * s);
      // back limbs (darker), body, front limbs
      limb(X, hipY, X - sw * 0.18 * s, Y, w, dark);
      limb(X, neckY + 0.06 * s, X + sw * 0.2 * s, hipY + 0.05 * s, w * 0.85, dark);
      limb(X, neckY, X, hipY, w * 1.35, color);
      limb(X, hipY, X + sw * 0.18 * s, Y, w, color);
      limb(X, neckY + 0.06 * s, X - sw * 0.2 * s, hipY + 0.05 * s, w * 0.85, color);
      if (gear === 'swords' || gear === 'blaster') {
        const hx = X - sw * 0.2 * s, hy = hipY + 0.05 * s;
        if (gear === 'swords') { limb(hx, hy, hx + 0.1 * s, hy - 0.5 * s, Math.max(1.5, w * 0.6), '#e6ecff'); limb(hx - 0.07 * s, hy - 0.06 * s, hx + 0.07 * s, hy - 0.04 * s, w * 0.6, '#c9a227'); }
        else { ctx.fillStyle = '#2b2b33'; ctx.fillRect(hx - 0.05 * s, hy - 0.3 * s, 0.1 * s, 0.3 * s); }
      }
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(X, neckY - 0.13 * s, 0.13 * s, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.arc(X - 0.04 * s, neckY - 0.17 * s, 0.045 * s, 0, 7); ctx.fill();
      if (crown) {
        const cy = neckY - 0.25 * s, cw = 0.16 * s;
        ctx.fillStyle = '#ffd21f';
        ctx.beginPath(); ctx.moveTo(X - cw, cy); ctx.lineTo(X - cw, cy - cw); ctx.lineTo(X - cw / 2, cy - cw * 0.5); ctx.lineTo(X, cy - cw * 1.2);
        ctx.lineTo(X + cw / 2, cy - cw * 0.5); ctx.lineTo(X + cw, cy - cw); ctx.lineTo(X + cw, cy); ctx.closePath(); ctx.fill();
      }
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
    // A floating weapon on a glowing pad
    function drawPickup(k, t) {
      const pad = proj(k.x, k.z), top = proj(k.x, k.z, 1.1 + Math.sin(t * 4 + k.z) * 0.12);
      if (!pad || !top || pad.d > 90) return;
      const w = WEAPONS[k.type];
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.ellipse(pad.x, pad.y, pad.s * 0.6, pad.s * 0.2, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = w.color; ctx.lineWidth = Math.max(2, pad.s * 0.08);
      ctx.beginPath(); ctx.ellipse(pad.x, pad.y, pad.s * 0.6, pad.s * 0.2, 0, 0, 7); ctx.stroke();
      ctx.shadowColor = w.color; ctx.shadowBlur = 14;
      ctx.font = `${Math.max(12, pad.s * 0.9)}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(w.icon, top.x, top.y);
      ctx.shadowBlur = 0;
    }
    function quad(pts, fill) {
      ctx.fillStyle = fill; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath(); ctx.fill();
    }

    function draw(t) {
      // sky with soft clouds
      const sky = ctx.createLinearGradient(0, 0, 0, HOR);
      sky.addColorStop(0, '#3f8cff'); sky.addColorStop(1, '#bfe3ff');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HOR + 1);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      [[0.15, 0.35, 1], [0.55, 0.2, 1.3], [0.85, 0.45, 0.9]].forEach(([fx, fy, k]) => {
        const x = ((fx * W + t * 6 * k) % (W + 120)) - 60, y = fy * HOR;
        ctx.beginPath(); ctx.arc(x, y, 14 * k, 0, 7); ctx.arc(x + 16 * k, y - 6 * k, 17 * k, 0, 7); ctx.arc(x + 34 * k, y, 13 * k, 0, 7); ctx.fill();
      });
      // water on both sides, with ripples rushing past
      const sea = ctx.createLinearGradient(0, HOR, 0, H);
      sea.addColorStop(0, '#7fd3ff'); sea.addColorStop(1, '#1d8fe0');
      ctx.fillStyle = sea; ctx.fillRect(0, HOR, W, H - HOR);
      const zNear = cz - CAM_BACK + 0.5, zFar = cz + 160;
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      for (let z = Math.floor(zNear / 5) * 5; z < zNear + 70; z += 5) {
        if (z < zNear) continue;
        for (const side of [-1, 1]) {
          const x = side * (ROAD + 2 + ((z * 7.3) % 9));
          const p = proj(x, z); if (!p) continue;
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.s * 0.6, p.s * 0.06, 0, 0, 7); ctx.fill();
        }
      }
      // track: alternating tiles for a sense of speed
      for (let z = Math.floor(zNear / 4) * 4; z < zFar; z += 4) {
        const z0 = Math.max(z, zNear), z1 = z + 4;
        quad([proj(-ROAD, z0), proj(ROAD, z0), proj(ROAD, z1), proj(-ROAD, z1)], (z / 4) % 2 ? '#e9e4ff' : '#dcd5fb');
      }
      // side walls with a top rail
      for (const side of [-1, 1]) {
        const xo = side * ROAD, xr = side * (ROAD + 0.3);
        quad([proj(xo, zNear), proj(xr, zNear), proj(xr, zFar), proj(xo, zFar)], '#a99ee8');
        quad([proj(xo, zNear, 0.35), proj(xo, zNear), proj(xo, zFar), proj(xo, zFar, 0.35)], '#8c7fe0');
        quad([proj(xo, zNear, 0.35), proj(xr, zNear, 0.35), proj(xr, zFar, 0.35), proj(xo, zFar, 0.35)], '#ffffff');
      }
      // centre dashes
      for (let z = Math.floor(zNear / 6) * 6; z < zFar; z += 6) {
        if (z < zNear) continue;
        quad([proj(-0.06, z), proj(0.06, z), proj(0.06, z + 2.5), proj(-0.06, z + 2.5)], 'rgba(140,127,224,.5)');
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
        const m = Math.min(e.n, MAX_ENEMY_DRAWN);
        for (let i = 0; i < m; i++) {
          const [ex, ez] = enemyPos(e, i);
          items.push({ z: ez, draw: () => figure(ex, ez, '#ff3b55', 1, i, t) });
        }
        items.push({ z: e.z - 1000, draw: () => bubble(e.x, e.z, 1.6, String(e.n), '#d6304d') });
      });
      track.pickups.forEach((k) => {
        if (k.taken || k.z < zNear || k.z > zFar) return;
        items.push({ z: k.z, draw: () => drawPickup(k, t) });
      });
      bullets.forEach((b) => items.push({ z: b.z, draw: () => {
        const a = proj(b.x, b.z, 0.55), c = proj(b.x, b.z + 0.8, 0.55);
        if (!a || !c) return;
        ctx.strokeStyle = '#fff3a0'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, a.s * 0.09);
        ctx.shadowColor = '#ffd21f'; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
        ctx.shadowBlur = 0;
      } }));
      if (track.finish < zFar) {
        items.push({ z: track.finish + 1, draw: () => figure(0, track.finish + 1, '#c2203f', 3.2, 0, t, true) });
        items.push({ z: -1001, draw: () => bubble(0, track.finish + 1, 3.6, 'BOSS ' + track.boss, '#8a1630') });
      }
      const m = Math.min(count, MAX_DRAWN);
      for (let i = 0; i < m; i++) {
        const [fx, fzz] = crowdPos(i);
        items.push({ z: fzz, draw: () => figure(fx, fzz, '#2f8bff', 1, i, t, false, weapon && weapon.type) });
      }
      if (mode !== 'end' || count > 0) items.push({ z: -1002, draw: () => bubble(cx, cz, 1.5 + crowdRadius() * 0.4, String(count), '#1f6fd6') });
      items.sort((p, q) => {
        const pz = p.z < -900 ? -1 : p.z, qz = q.z < -900 ? -1 : q.z; // labels go on top
        if (pz === -1 || qz === -1) return pz === -1 ? 1 : -1;
        return qz - pz;
      });
      items.forEach((it) => it.draw());
      // shield bubble around the crowd
      if (weapon && weapon.type === 'shield') {
        const p = proj(cx, cz, 0.5);
        if (p) {
          const R = crowdRadius() + 0.4;
          ctx.fillStyle = 'rgba(127,211,255,.18)'; ctx.strokeStyle = 'rgba(190,235,255,.8)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(p.x, p.y - p.s * 0.2, R * p.s, R * p.s * 0.75, 0, 0, 7); ctx.fill(); ctx.stroke();
        }
      }
      // active weapon badge with a timer bar
      if (weapon) {
        const w = WEAPONS[weapon.type], bw = 150, x0 = 12, y0 = 12;
        ctx.fillStyle = 'rgba(20,18,40,.6)'; ctx.beginPath(); ctx.roundRect(x0, y0, bw, 40, 14); ctx.fill();
        ctx.font = '22px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(w.icon, x0 + 10, y0 + 20);
        ctx.font = '800 15px -apple-system, system-ui, sans-serif'; ctx.fillStyle = '#fff';
        ctx.fillText(w.name, x0 + 42, y0 + 14);
        ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(x0 + 42, y0 + 26, bw - 56, 6);
        ctx.fillStyle = w.color; ctx.fillRect(x0 + 42, y0 + 26, (bw - 56) * Math.max(0, weapon.left / w.secs), 6);
      }

      // particles
      particles = particles.filter((p) => p.t < 0.8);
      particles.forEach((p) => {
        ctx.globalAlpha = 1 - p.t / 0.8; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x + p.vx * p.t, p.y + p.vy * p.t + 500 * p.t * p.t, 4, 0, 7); ctx.fill();
      });
      ctx.globalAlpha = 1;
      // gate pop-ups
      hits = hits.filter((h) => h.t < 0.9);
      hits.forEach((h, idx) => {
        const yy = H * 0.45 + idx * 42 - h.t * 60; // several pop-ups stack instead of overlapping
        ctx.globalAlpha = 1 - h.t / 0.9;
        ctx.font = '900 34px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = h.good ? '#ffffff' : '#ffdde3';
        ctx.strokeStyle = h.good ? '#1f6fd6' : '#b0213b'; ctx.lineWidth = 6;
        ctx.strokeText(h.text, W / 2, yy); ctx.fillText(h.text, W / 2, yy);
      });
      ctx.globalAlpha = 1;
      if (flash > 0) { ctx.fillStyle = `rgba(255,40,70,${flash})`; ctx.fillRect(0, 0, W, H); }
      if (mode === 'ready') {
        ctx.fillStyle = 'rgba(20,18,31,.55)'; ctx.beginPath(); ctx.roundRect(W / 2 - 130, H * 0.42 - 34, 260, 68, 20); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '800 22px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('Drag to run  👆', W / 2, H * 0.42);
      }
    }
    // Glass gate panels with glowing frames and a big number
    function drawGate(g) {
      g.ops.forEach((op, side) => {
        const x0 = side === 0 ? -ROAD : 0.08, x1 = side === 0 ? -0.08 : ROAD;
        const used = g.used !== -1;
        const p0 = proj(x0, g.z), p1 = proj(x1, g.z), p2 = proj(x1, g.z, 2.4), p3 = proj(x0, g.z, 2.4);
        if (!p0) return;
        const ok = good(op);
        const base = ok ? [40, 140, 255] : [255, 50, 80];
        const a = used ? 0.12 : 0.55;
        const grad = ctx.createLinearGradient(0, p3.y, 0, p0.y);
        grad.addColorStop(0, `rgba(${base},${a * 0.5})`); grad.addColorStop(1, `rgba(${base},${a})`);
        quad([p0, p1, p2, p3], grad);
        // shine stripe
        quad([proj(x0 + 0.3, g.z, 0.2), proj(x0 + 0.6, g.z, 0.2), proj(x0 + 1.1, g.z, 2.2), proj(x0 + 0.8, g.z, 2.2)], `rgba(255,255,255,${used ? 0.05 : 0.18})`);
        const frame = ok ? '#1b6fe0' : '#d01c3e', pw = Math.max(2, p0.s * 0.16);
        ctx.fillStyle = frame;
        ctx.fillRect(p0.x - pw / 2, p3.y, pw, p0.y - p3.y); ctx.fillRect(p1.x - pw / 2, p2.y, pw, p1.y - p2.y);
        ctx.fillRect(p3.x - pw / 2, p3.y - pw, p2.x - p3.x + pw, pw * 1.4);
        if (!used || g.used !== side) {
          const fs = Math.max(10, p0.s * 1.0);
          ctx.font = `900 ${fs}px -apple-system, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.globalAlpha = used ? 0.35 : 1;
          ctx.lineWidth = Math.max(2, fs * 0.14); ctx.strokeStyle = frame;
          const tx = (p0.x + p1.x) / 2, ty = (p0.y + p3.y) / 2;
          ctx.strokeText(label(op), tx, ty); ctx.fillStyle = '#fff'; ctx.fillText(label(op), tx, ty);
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
    _test: { generate, apply, WEAPONS },
    bestLabel: () => { const l = store.get('crowd:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
