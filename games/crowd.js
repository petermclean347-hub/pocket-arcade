// Crowd Run — hold the line: your squad fires up the road at incoming enemies, shoot gates to grow
// them, shoot open weapon gates to upgrade your gun, beat the boss, then spend coins on upgrades.
(function () {
  const { store, el, overlay, toast, buzz } = window.Arcade;
  const { ROAD, SQ_Z, SPAWN, GUNS, UPGRADES, MAX_DRAWN, createSim } = window.SquadSim;
  const CAM_Z = SQ_Z - 11; // camera sits further back with a longer lens so distant enemies read clearly

  function mount(stage, { barRight }) {
    let level = store.get('squad:level', 1);
    let bank = store.get('squad:coins', 0);
    let upg = store.get('squad:upg', {});
    let sim = null, mode = 'shop', targetX = 0, raf = 0, last = 0, logSeen = 0;
    let particles = [], booms = [], pops = [], leaks = [], flash = 0, gateFlash = new Map();

    const wrap = el('div', 'squad-wrap');
    const canvas = el('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;border-radius:18px;';
    wrap.appendChild(canvas);
    stage.appendChild(wrap);
    const lvl = el('div', 'icon-btn small', '');
    lvl.style.cssText += 'width:auto;padding:0 12px;font-weight:700;';
    barRight.appendChild(lvl);
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, FOCAL = 0, HOR = 0, CAMH = 0;

    // ---------- shop between levels ----------
    let shopEl = null;
    function showShop(result) {
      mode = 'shop';
      lvl.textContent = 'Lv ' + level;
      if (shopEl) shopEl.remove();
      shopEl = el('div', 'shop');
      const head = el('div', 'shop-head', `<div><small>Next up</small><b>Level ${level}</b></div><div class="bank">🪙 <b>${Math.floor(bank)}</b></div>`);
      shopEl.appendChild(head);
      if (result) {
        const r = el('div', 'shop-result ' + (result.won ? 'won' : 'lost'),
          `<b>${result.won ? '🏆 Victory!' : result.reason === 'breached' ? '💔 Too many got past' : '💀 Overrun'}</b><span>+${result.coins} coins${result.won ? '' : ' · upgrade and try again'}</span>`);
        shopEl.appendChild(r);
      }
      const list = el('div', 'shop-list');
      Object.entries(UPGRADES).forEach(([key, u]) => {
        const l = upg[key] || 0, maxed = l >= u.max, cost = maxed ? 0 : u.cost(l);
        const row = el('div', 'up-row');
        row.innerHTML = `<span class="up-icon">${u.icon}</span>
          <span class="up-text"><b>${u.name} <i>Lv ${l}${maxed ? ' · MAX' : ''}</i></b><small>${maxed ? u.desc(l) : u.desc(l + 1)}</small></span>`;
        const btn = el('button', 'up-buy', maxed ? 'MAX' : '🪙 ' + cost);
        btn.disabled = maxed || bank < cost;
        btn.onclick = () => {
          if (maxed || bank < cost) return;
          bank -= cost; upg[key] = l + 1;
          store.set('squad:coins', bank); store.set('squad:upg', upg);
          buzz(15); showShop(result);
        };
        row.appendChild(btn);
        list.appendChild(row);
      });
      shopEl.appendChild(list);
      const play = el('button', 'btn', '▶ Play level ' + level);
      play.onclick = start;
      shopEl.appendChild(play);
      wrap.appendChild(shopEl);
    }

    function start() {
      if (shopEl) { shopEl.remove(); shopEl = null; }
      sim = createSim(level, upg, Math.random);
      targetX = 0; logSeen = 0; particles = []; booms = []; pops = []; leaks = []; flash = 0; gateFlash = new Map();
      mode = 'ready';
      lvl.textContent = 'Lv ' + level;
    }

    function finish() {
      const won = sim.state === 'won';
      const coins = Math.floor(sim.coins);
      bank += coins;
      store.set('squad:coins', bank);
      if (won) { level++; store.set('squad:level', level); toast(stage, 'Victory!'); }
      mode = 'over';
      setTimeout(() => showShop({ won, coins, reason: sim.reason }), won ? 1200 : 900);
    }

    // ---------- projection ----------
    function resize() {
      const dpr = window.devicePixelRatio || 1;
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      FOCAL = W * 0.95 * (SQ_Z - CAM_Z) / 7; HOR = H * 0.16;
      CAMH = (H * 0.64) / (FOCAL / (SQ_Z - CAM_Z));
    }
    function proj(x, z, y = 0) {
      const d = z - CAM_Z;
      if (d < 0.3) return null;
      const s = FOCAL / d;
      return { x: W / 2 + x * s, y: HOR + (CAMH - y) * s, s, d };
    }
    function quad(pts, fill) {
      if (pts.some((p) => !p)) return;
      ctx.fillStyle = fill; ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath(); ctx.fill();
    }
    function textAt(text, x, y, size, fill, stroke) {
      ctx.font = `900 ${size}px -apple-system, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (stroke) { ctx.lineWidth = Math.max(2, size * 0.16); ctx.strokeStyle = stroke; ctx.strokeText(text, x, y); }
      ctx.fillStyle = fill; ctx.fillText(text, x, y);
    }
    function hpBar(x, y, w, frac, color) {
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, 7, 4); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x - w / 2 + 1, y + 1, Math.max(0, (w - 2) * frac), 5, 3); ctx.fill();
    }

    // ---------- figures ----------
    function figure(x, z, color, scale, phase, t, crown, gun) {
      const p = proj(x, z);
      if (!p || p.d > 140) return;
      const s = p.s * scale;
      const moving = mode === 'run';
      const sw = moving ? Math.sin(t * 14 + phase) : 0;
      const bob = moving ? Math.abs(Math.cos(t * 14 + phase)) * 0.05 * s : 0;
      const X = p.x, Y = p.y - bob;
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 0.22 * s, 0.07 * s, 0, 0, 7); ctx.fill();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const hipY = Y - 0.42 * s, neckY = Y - 0.78 * s;
      const limb = (x1, y1, x2, y2, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
      const dark = color === '#2f8bff' ? '#1a5fc4' : color === '#ff3b55' ? '#b8172f' : '#5a0a18';
      const w = Math.max(1.5, 0.11 * s);
      limb(X, hipY, X - sw * 0.18 * s, Y, w, dark);
      limb(X, neckY + 0.06 * s, X + sw * 0.2 * s, hipY + 0.05 * s, w * 0.85, dark);
      limb(X, neckY, X, hipY, w * 1.35, color);
      limb(X, hipY, X + sw * 0.18 * s, Y, w, color);
      if (gun) {
        // arms forward holding a gun pointed up the road
        limb(X, neckY + 0.08 * s, X + 0.05 * s, neckY + 0.22 * s, w * 0.85, color);
        ctx.fillStyle = '#23232b'; ctx.fillRect(X + 0.01 * s, neckY - 0.08 * s, 0.09 * s, 0.32 * s);
      } else {
        limb(X, neckY + 0.06 * s, X - sw * 0.2 * s, hipY + 0.05 * s, w * 0.85, color);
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
      return { x: X, top: neckY - 0.3 * s, s };
    }

    // ---------- gates ----------
    function drawGate(g) {
      if (g.z > SPAWN - 5 || g.z < CAM_Z + 1) return;
      const p0 = proj(g.x0, g.z), p1 = proj(g.x1, g.z), p2 = proj(g.x1, g.z, 2.4), p3 = proj(g.x0, g.z, 2.4);
      if (!p0 || !p3) return;
      const flashT = gateFlash.get(g) || 0;
      let rgb, frame, title, sub = null;
      if (g.kind === 'weapon') {
        const nextGun = GUNS[Math.min(GUNS.length - 1, sim.tier + 1)];
        const open = g.lock <= 0;
        rgb = open ? [60, 220, 120] : [160, 80, 255]; frame = open ? '#1c9c52' : '#6b2bd6';
        title = nextGun.icon; sub = open ? nextGun.name + '!' : '🔒 ' + Math.ceil(g.lock);
        if (sim.tier >= GUNS.length - 1) { title = '⭐'; sub = 'MAX'; }
      } else if (g.kind === 'mult') {
        rgb = [40, 140, 255]; frame = '#1b6fe0'; title = '×' + g.val;
      } else {
        const ok = g.val >= 0;
        rgb = ok ? [40, 140, 255] : [255, 50, 80]; frame = ok ? '#1b6fe0' : '#d01c3e';
        title = (ok ? '+' : '−') + Math.abs(g.val);
      }
      const a = g.used ? 0.12 : 0.55;
      const grad = ctx.createLinearGradient(0, p3.y, 0, p0.y);
      grad.addColorStop(0, `rgba(${rgb},${a * 0.5})`); grad.addColorStop(1, `rgba(${rgb},${a})`);
      quad([p0, p1, p2, p3], grad);
      if (flashT > 0) quad([p0, p1, p2, p3], `rgba(255,255,255,${flashT * 0.5})`);
      const pw = Math.max(2, p0.s * 0.16);
      ctx.fillStyle = frame;
      ctx.fillRect(p0.x - pw / 2, p3.y, pw, p0.y - p3.y); ctx.fillRect(p1.x - pw / 2, p2.y, pw, p1.y - p2.y);
      ctx.fillRect(p3.x - pw / 2, p3.y - pw, p2.x - p3.x + pw, pw * 1.4);
      if (g.used) return;
      const cx = (p0.x + p1.x) / 2, cy = (p0.y + p3.y) / 2;
      const fs = Math.max(10, p0.s * 1.0) * (1 + flashT * 0.25);
      textAt(title, cx, sub ? cy - fs * 0.35 : cy, fs, '#fff', frame);
      if (sub) textAt(sub, cx, cy + fs * 0.55, fs * 0.5, '#fff', frame);
      if (g.kind === 'weapon' && g.lock > 0) hpBar(cx, cy + fs * 0.95, (p1.x - p0.x) * 0.7, g.lock / g.lock0, '#ffd21f');
    }

    // ---------- scene ----------
    function draw(t) {
      const sky = ctx.createLinearGradient(0, 0, 0, HOR);
      sky.addColorStop(0, '#3f8cff'); sky.addColorStop(1, '#bfe3ff');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HOR + 1);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      [[0.15, 0.35, 1], [0.55, 0.2, 1.3], [0.85, 0.45, 0.9]].forEach(([fx, fy, k]) => {
        const x = ((fx * W + t * 6 * k) % (W + 120)) - 60, y = fy * HOR;
        ctx.beginPath(); ctx.arc(x, y, 14 * k, 0, 7); ctx.arc(x + 16 * k, y - 6 * k, 17 * k, 0, 7); ctx.arc(x + 34 * k, y, 13 * k, 0, 7); ctx.fill();
      });
      const sea = ctx.createLinearGradient(0, HOR, 0, H);
      sea.addColorStop(0, '#7fd3ff'); sea.addColorStop(1, '#1d8fe0');
      ctx.fillStyle = sea; ctx.fillRect(0, HOR, W, H - HOR);
      const d = sim ? sim.d : 0;
      const zNear = CAM_Z + 0.5, zFar = SPAWN + 40;
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      for (let k = 0; k < 16; k++) {
        const z = ((k * 5 - d) % 80 + 80) % 80 + zNear;
        for (const side of [-1, 1]) {
          const p = proj(side * (ROAD + 2 + ((k * 7.3) % 9)), z); if (!p) continue;
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.s * 0.6, p.s * 0.06, 0, 0, 7); ctx.fill();
        }
      }
      // track tiles scroll toward you
      const off = d % 8;
      for (let z = zNear - off - 8; z < zFar; z += 4) {
        const z0 = Math.max(z, zNear), z1 = z + 4;
        if (z1 <= zNear) continue;
        quad([proj(-ROAD, z0), proj(ROAD, z0), proj(ROAD, z1), proj(-ROAD, z1)], Math.round((z + off) / 4) % 2 ? '#e9e4ff' : '#dcd5fb');
      }
      for (const side of [-1, 1]) {
        const xo = side * ROAD, xr = side * (ROAD + 0.3);
        quad([proj(xo, zNear), proj(xr, zNear), proj(xr, zFar), proj(xo, zFar)], '#a99ee8');
        quad([proj(xo, zNear, 0.35), proj(xo, zNear), proj(xo, zFar), proj(xo, zFar, 0.35)], '#8c7fe0');
        quad([proj(xo, zNear, 0.35), proj(xr, zNear, 0.35), proj(xr, zFar, 0.35), proj(xo, zFar, 0.35)], '#ffffff');
      }
      // defence line in front of the squad
      quad([proj(-ROAD, SQ_Z + 0.5), proj(ROAD, SQ_Z + 0.5), proj(ROAD, SQ_Z + 0.65), proj(-ROAD, SQ_Z + 0.65)], 'rgba(47,139,255,.35)');
      if (!sim) return;

      const items = [];
      sim.gates.forEach((g) => items.push({ z: g.z, draw: () => drawGate(g) }));
      sim.enemies.forEach((e, i) => {
        if (e.z > SPAWN) return;
        items.push({ z: e.z, draw: () => {
          const f = figure(e.x, e.z, e.brute ? '#a3122e' : '#ff3b55', e.size, i, t);
          if (f && (e.brute || e.hp < e.maxHp) && f.s > 8) hpBar(f.x, f.top - 10, Math.max(18, f.s * 0.5), e.hp / e.maxHp, '#ff3b55');
        } });
      });
      if (sim.boss && sim.boss.hp > 0 && sim.boss.z < SPAWN) {
        const b = sim.boss;
        items.push({ z: b.z, draw: () => {
          const f = figure(0, b.z, '#c2203f', 3.4, 0, t, true);
          if (f) { hpBar(f.x, f.top - 26, Math.max(60, f.s * 0.9), b.hp / b.maxHp, '#ff3b55'); textAt('BOSS', f.x, f.top - 38, 14, '#fff', '#8a1630'); }
        } });
      }
      const m = Math.min(sim.count, MAX_DRAWN);
      for (let i = 0; i < m; i++) {
        const [fx, fz] = sim.soldierPos(i);
        items.push({ z: fz, draw: () => figure(fx, fz, '#2f8bff', 1, i, t, false, true) });
      }
      sim.bullets.forEach((b) => items.push({ z: b.z, draw: () => {
        const a = proj(b.x, b.z, 0.6), c = proj(b.x + b.vx * 0.02, b.z + (b.rocket ? 1 : 1.6), 0.6);
        if (!a || !c) return;
        ctx.strokeStyle = b.rocket ? '#ff8a1f' : '#fff3a0'; ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(2, a.s * (b.rocket ? 0.18 : 0.08));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
      } }));
      items.sort((p, q) => q.z - p.z);
      items.forEach((it) => it.draw());

      // explosions and sparks
      booms = booms.filter((b) => b.t < 0.4);
      booms.forEach((b) => {
        const p = proj(b.x, b.z, 0.5); if (!p) return;
        const r = p.s * (b.big ? 3 : 1.2) * (0.4 + b.t * 2);
        ctx.fillStyle = `rgba(255,${160 - b.t * 200},40,${1 - b.t / 0.4})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
      });
      particles = particles.filter((p) => p.t < 0.7);
      particles.forEach((p) => {
        ctx.globalAlpha = 1 - p.t / 0.7; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x + p.vx * p.t, p.y + p.vy * p.t + 500 * p.t * p.t, 3.5, 0, 7); ctx.fill();
      });
      ctx.globalAlpha = 1;

      // squad size
      const head = proj(sim.x, SQ_Z, 1.9 + Math.sqrt(m) * 0.05);
      if (head && sim.count > 0) {
        ctx.font = '800 20px -apple-system, system-ui, sans-serif';
        const txt = String(sim.count), w = ctx.measureText(txt).width + 22;
        ctx.fillStyle = '#1f6fd6'; ctx.beginPath(); ctx.roundRect(head.x - w / 2, head.y - 16, w, 30, 12); ctx.fill();
        textAt(txt, head.x, head.y - 1, 20, '#fff');
      }
      // pop-up messages
      pops = pops.filter((h) => h.t < 1);
      pops.forEach((h, i) => { ctx.globalAlpha = 1 - h.t; textAt(h.text, W / 2, H * 0.42 + i * 40 - h.t * 50, 30, '#fff', h.color); });
      ctx.globalAlpha = 1;
      if (flash > 0) { ctx.fillStyle = `rgba(255,40,70,${flash})`; ctx.fillRect(0, 0, W, H); }
      leaks = leaks.filter((l) => l.t < 0.8);
      leaks.forEach((l) => {
        const p = proj(l.x, SQ_Z - 2); if (!p) return;
        const g = ctx.createRadialGradient(p.x, H, 0, p.x, H, 120);
        g.addColorStop(0, `rgba(255,30,60,${0.7 * (1 - l.t / 0.8)})`); g.addColorStop(1, 'rgba(255,30,60,0)');
        ctx.fillStyle = g; ctx.fillRect(p.x - 120, H - 120, 240, 120);
      });

      // HUD: progress to the boss, coins, current gun
      const pw = W - 120;
      ctx.fillStyle = 'rgba(20,18,40,.45)'; ctx.beginPath(); ctx.roundRect(12, 12, pw, 14, 7); ctx.fill();
      ctx.fillStyle = '#ffd21f'; ctx.beginPath(); ctx.roundRect(14, 14, (pw - 4) * sim.progress(), 10, 5); ctx.fill();
      ctx.font = '16px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('👑', 12 + pw, 19);
      ctx.fillStyle = 'rgba(20,18,40,.55)'; ctx.beginPath(); ctx.roundRect(W - 96, 8, 84, 24, 12); ctx.fill();
      textAt('🪙 ' + Math.floor(sim.coins), W - 54, 20, 14, '#fff');
      const gun = GUNS[sim.tier];
      ctx.fillStyle = 'rgba(20,18,40,.55)'; ctx.beginPath(); ctx.roundRect(12, 34, 118, 28, 12); ctx.fill();
      ctx.font = '800 14px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      ctx.fillText(gun.icon + ' ' + gun.name, 22, 48);
      // hearts: every enemy that slips past costs one
      const hw = 132, hx = W - hw - 12, hy = 34, low = sim.health <= Math.max(2, sim.maxHealth * 0.3);
      ctx.fillStyle = low && Math.sin(t * 10) > 0 ? 'rgba(200,20,50,.75)' : 'rgba(20,18,40,.55)';
      ctx.beginPath(); ctx.roundRect(hx, hy, hw, 28, 12); ctx.fill();
      ctx.font = '15px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('❤️', hx + 8, hy + 14);
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.roundRect(hx + 32, hy + 9, hw - 78, 10, 5); ctx.fill();
      ctx.fillStyle = '#ff3b55'; ctx.beginPath(); ctx.roundRect(hx + 32, hy + 9, (hw - 78) * (sim.health / sim.maxHealth), 10, 5); ctx.fill();
      ctx.font = '800 13px -apple-system, system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
      ctx.fillText(sim.health + '/' + sim.maxHealth, hx + hw - 8, hy + 15);

      if (mode === 'ready') {
        ctx.fillStyle = 'rgba(20,18,31,.6)'; ctx.beginPath(); ctx.roundRect(16, H * 0.4 - 44, W - 32, 92, 20); ctx.fill();
        textAt('Drag to move 👆', W / 2, H * 0.4 - 12, 22, '#fff');
        ctx.font = `600 ${Math.min(13, W / 30)}px -apple-system, system-ui, sans-serif`; ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.textAlign = 'center';
        ctx.fillText('Shoot every enemy: each one that gets past costs ❤️', W / 2, H * 0.4 + 12);
        ctx.fillText('Shoot gates to raise them · shoot 🔒 to unlock guns', W / 2, H * 0.4 + 30);
      }
    }

    // ---------- turn game events into effects ----------
    function burst(x, z, color, n) {
      const p = proj(x, z, 0.5); if (!p) return;
      for (let i = 0; i < n; i++) particles.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 300, vy: -Math.random() * 300, t: 0, color });
    }
    function react() {
      for (; logSeen < sim.log.length; logSeen++) {
        const e = sim.log[logSeen];
        if (e.type === 'gate') pops.push({ text: e.mult ? '×' + e.mult : (e.val >= 0 ? '+' : '−') + Math.abs(e.val), color: e.val < 0 ? '#b0213b' : '#1f6fd6', t: 0 }), buzz(e.val < 0 ? 35 : 12);
        if (e.type === 'weapon') { pops.push({ text: GUNS[e.tier].icon + ' ' + GUNS[e.tier].name + '!', color: '#1c9c52', t: 0 }); buzz(30); }
        if (e.type === 'unlock') { pops.push({ text: '🔓 Unlocked!', color: '#6b2bd6', t: 0 }); buzz(20); }
        if (e.type === 'locked') pops.push({ text: '🔒 Still locked', color: '#6b2bd6', t: 0 });
        if (e.type === 'hit') { flash = Math.min(0.35, flash + 0.12); buzz(e.boss ? 60 : 25); }
        if (e.type === 'escape') {
          pops.push({ text: '−' + e.dmg + ' ❤️ Missed one!', color: '#b0213b', t: 0 });
          flash = Math.min(0.45, flash + 0.2); buzz(45);
          leaks.push({ x: e.x, t: 0 });
        }
      }
      for (const f of sim.fx) {
        if (f.kind === 'boom') booms.push({ x: f.x, z: f.z, t: 0, big: f.big });
        else burst(f.x, f.z, f.color, f.n);
      }
      sim.fx.length = 0;
    }

    function loop(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      if (sim && mode === 'run') {
        // remember gate numbers so a gate that just went up flashes
        const before = new Map(sim.gates.map((g) => [g, g.val]));
        for (let k = 0; k < 3; k++) sim.step(dt / 3, targetX);
        sim.gates.forEach((g) => { if (before.has(g) && before.get(g) !== g.val) gateFlash.set(g, 1); });
        react();
        if (sim.state !== 'run') finish();
      }
      gateFlash.forEach((v, g) => (v - dt * 4 <= 0 ? gateFlash.delete(g) : gateFlash.set(g, v - dt * 4)));
      particles.forEach((p) => (p.t += dt)); booms.forEach((b) => (b.t += dt)); pops.forEach((p) => (p.t += dt)); leaks.forEach((l) => (l.t += dt));
      flash = Math.max(0, flash - dt);
      if (W && H) draw(now / 1000);
      raf = requestAnimationFrame(loop);
    }

    // ---------- input: drag sideways to move the squad ----------
    let px = null;
    canvas.addEventListener('pointerdown', (e) => {
      px = e.clientX; canvas.setPointerCapture(e.pointerId);
      if (mode === 'ready') mode = 'run';
    });
    canvas.addEventListener('pointermove', (e) => {
      if (px === null || !sim) return;
      targetX += ((e.clientX - px) / (W * 0.8)) * (2 * ROAD) * 1.15;
      targetX = Math.max(-ROAD + 0.3, Math.min(ROAD - 0.3, targetX));
      px = e.clientX;
    });
    const up = () => { px = null; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    showShop(null);
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }

  window.Arcade.register('crowd', {
    title: 'Crowd Run',
    mount,
    bestLabel: () => { const l = store.get('squad:level', 1); return l > 1 ? 'Level ' + l : ''; },
  });
})();
