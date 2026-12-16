// Crowd Run game rules, kept free of drawing code so they can be tested on their own.
// Your squad holds the bottom of the road and fires forward; gates, enemies and a boss come at you.
(function (root) {
  const ROAD = 3;          // road spans x in [-ROAD, ROAD]
  const SQ_Z = 0;          // the squad's front line
  const SPAWN = 110;       // things appear this far up the road
  const BULLET_SPEED = 60;
  const MAX_SHOOTERS = 10; // bullets per volley are capped; extra troops add damage instead
  const MAX_DRAWN = 120;
  const MAX_TROOPS = 999;

  const GUNS = [
    { name: 'Pistol',  icon: '🔫', every: 0.34, dmg: 1 },
    { name: 'SMG',     icon: '🔫', every: 0.22, dmg: 1 },
    { name: 'Rifle',   icon: '🎯', every: 0.32, dmg: 3 },
    { name: 'Shotgun', icon: '💥', every: 0.55, dmg: 1.6, pellets: 3 },
    { name: 'Minigun', icon: '⚙️', every: 0.09, dmg: 1.2 },
    { name: 'Rockets', icon: '🚀', every: 0.75, dmg: 8, splash: 1.3 },
  ];

  const startTroops = (l) => 5 + 2 * l;
  const startHealth = (l) => D.baseHealth + 2 * l;
  const UPGRADES = {
    troops: { name: 'Recruits',  icon: '👥', max: 15, cost: (l) => Math.round(40 * 1.6 ** l), desc: (l) => `Start with ${startTroops(l)} soldiers` },
    damage: { name: 'Firepower', icon: '💪', max: 20, cost: (l) => Math.round(45 * 1.62 ** l), desc: (l) => `+${l * 12}% damage` },
    rate:   { name: 'Fire rate', icon: '⚡', max: 15, cost: (l) => Math.round(45 * 1.62 ** l), desc: (l) => `+${Math.round((1 / 0.94 ** l - 1) * 100)}% faster shooting` },
    weapon: { name: 'Armory',    icon: '🎖️', max: 3,  cost: (l) => Math.round(250 * 3.2 ** l), desc: (l) => `Start with the ${GUNS[l].name}` },
    armor:  { name: 'Armor',     icon: '❤️', max: 10, cost: (l) => Math.round(40 * 1.6 ** l), desc: (l) => `${startHealth(l)} hearts` },
    loot:   { name: 'Loot',      icon: '🪙', max: 8,  cost: (l) => Math.round(60 * 1.85 ** l), desc: (l) => `+${l * 15}% coins` },
  };

  // Difficulty knobs (tuned with tests/squad-bot.js)
  const D = { waveBase: 3, waveLevel: 2.0, hpLevel: 0.35, hpCurve: 0.003, bruteLevel: 7, bossBase: 120, bossLevel: 130, bossCurve: 2, bossMinions: 3.2, maxLevel: 21, baseHealth: 10 };

  // ---------- level layout ----------
  function makeLevel(realLevel, rng) {
    const level = Math.min(realLevel, D.maxLevel); // difficulty stops rising here so every level stays beatable
    const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
    const events = [];
    const length = Math.min(320 + level * 25, 720);
    let T = 30, i = 0, sinceWeapon = 0;
    while (T < length) {
      const kind = i % 3 === 1 ? 'gates' : 'enemies';
      if (kind === 'gates') {
        const row = i;
        sinceWeapon++;
        const weaponRow = sinceWeapon >= 2 && rng() < 0.6;
        const gate = () => {
          const r = rng();
          if (r < 0.15 && level > 1) return { kind: 'mult', val: 2 };
          return { kind: 'troop', val: rng() < 0.55 ? -ri(4, 8 + level * 2) : ri(2, 6 + level) };
        };
        const left = weaponRow && rng() < 0.5 ? { kind: 'weapon', lock: 14 + level * 7 } : gate();
        const right = weaponRow && left.kind !== 'weapon' ? { kind: 'weapon', lock: 14 + level * 7 } : gate();
        if (weaponRow) sinceWeapon = 0;
        events.push({ T, type: 'gate', row, x0: -ROAD, x1: -0.08, ...left });
        events.push({ T, type: 'gate', row, x0: 0.08, x1: ROAD, ...right });
      } else {
        const n = Math.round(D.waveBase + level * D.waveLevel + i * 0.8 + rng() * 5);
        const wide = rng() < 0.22;
        const cx = wide ? 0 : (rng() * 2 - 1) * 1.8;
        const hp = 1 + level * D.hpLevel + level * level * D.hpCurve;
        for (let k = 0; k < n; k++) {
          const x = wide ? (k / Math.max(1, n - 1)) * 5.2 - 2.6 + (rng() - 0.5) * 0.2 : cx + (rng() - 0.5) * Math.min(2.4, 0.5 + n * 0.08);
          events.push({ T: T + rng() * Math.min(6, 1 + n * 0.15), type: 'enemy', x: Math.max(-2.8, Math.min(2.8, x)), hp, run: 1.5 + rng() * 1.5, kill: 1, size: 1 });
        }
        if (level >= 2 && rng() < 0.4) events.push({ T: T + 3, type: 'enemy', x: (rng() * 2 - 1) * 1.5, hp: 15 + level * D.bruteLevel, run: 0.8, kill: 5, size: 1.8, brute: true });
      }
      T += 15 + rng() * 7;
      i++;
    }
    events.push({ T: length + 25, type: 'boss', hp: D.bossBase + level * D.bossLevel + level * level * D.bossCurve });
    events.sort((a, b) => a.T - b.T);
    return { events, bossT: length + 25 };
  }

  // ---------- simulation ----------
  function createSim(realLevel, upg, rng) {
    const lay = makeLevel(realLevel, rng);
    const level = Math.min(realLevel, D.maxLevel);
    const s = {
      level, rng, t: 0, d: 0,
      speed: Math.min(7 + level * 0.2, 11),
      count: startTroops(upg.troops || 0),
      health: startHealth(upg.armor || 0), maxHealth: startHealth(upg.armor || 0), escaped: 0,
      x: 0, tier: upg.weapon || 0,
      dmgMult: 1 + 0.12 * (upg.damage || 0),
      rateMult: 0.94 ** (upg.rate || 0),
      coinMult: 1 + 0.15 * (upg.loot || 0),
      fireT: 0, bossAtk: 0,
      events: lay.events, next: 0, bossT: lay.bossT,
      gates: [], enemies: [], bullets: [], boss: null,
      coins: 0, kills: 0, state: 'run', log: [], fx: [],
    };

    s.frontDepth = () => 0.17 * Math.sqrt(Math.min(s.count, MAX_DRAWN)) * 0.8 + 0.2;
    // soldier i stands in a sunflower formation with its front edge on the squad line
    s.soldierPos = (i) => {
      const r = 0.17 * Math.sqrt(i + 0.5), a = i * 2.39996;
      return [Math.max(-ROAD + 0.15, Math.min(ROAD - 0.15, s.x + r * Math.cos(a))), SQ_Z - s.frontDepth() + 0.2 + r * Math.sin(a) * 0.8];
    };
    const event = (type, data) => { s.log.push({ type, t: s.t, ...data }); };
    const reward = (n) => { s.coins += n * s.coinMult; };

    function spawn() {
      while (s.next < s.events.length && s.events[s.next].T - s.d < SPAWN) {
        const e = s.events[s.next++];
        const z = e.T - s.d;
        if (e.type === 'gate') s.gates.push({ ...e, z, hits: 0, used: false, lock0: e.lock || 1 });
        else if (e.type === 'enemy') s.enemies.push({ ...e, z, maxHp: e.hp });
        else if (e.type === 'boss') s.boss = { z, hp: e.hp, maxHp: e.hp };
      }
    }

    function fire() {
      const gun = GUNS[s.tier];
      const shooters = Math.min(s.count, MAX_SHOOTERS);
      const dmg = gun.dmg * s.dmgMult * Math.min(5, Math.max(1, (s.count / shooters) ** 0.35)); // a bigger squad hits harder, with limits
      for (let i = 0; i < shooters; i++) {
        const [x, z] = s.soldierPos(Math.floor(rng() * Math.min(s.count, MAX_DRAWN)));
        const pellets = gun.pellets || 1;
        for (let p = 0; p < pellets; p++) {
          const vx = pellets > 1 ? (p - (pellets - 1) / 2) * 3.2 : (rng() - 0.5) * 2.4; // a little spray widens what the squad covers
          s.bullets.push({ x, z: Math.max(z, SQ_Z - 0.2), vx, dmg, splash: gun.splash || 0, life: 1.4, rocket: !!gun.splash });
        }
      }
    }

    function damageEnemy(e, dmg) {
      e.hp -= dmg;
      if (e.hp <= 0 && !e.dead) {
        e.dead = true; s.kills++;
        reward(e.brute ? 3 : 0.6);
        s.fx.push({ kind: 'pop', x: e.x, z: e.z, color: '#ff3b55', n: e.brute ? 14 : 5 });
      }
    }

    function hitGate(g, b) {
      if (g.kind === 'troop') {
        // each +1 costs more the higher the number already is, up to a cap
        g.hits += b.dmg;
        const cap = 12 + s.level * 3;
        let step = (2 + s.level * 0.4) * (1 + Math.max(0, g.val) / 5);
        while (g.hits >= step && g.val < cap) { g.hits -= step; g.val += 1; step = (2 + s.level * 0.4) * (1 + Math.max(0, g.val) / 5); }
      } else if (g.kind === 'weapon' && g.lock > 0) {
        g.lock = Math.max(0, g.lock - b.dmg);
        if (g.lock === 0) { event('unlock', {}); s.fx.push({ kind: 'pop', x: (g.x0 + g.x1) / 2, z: g.z, color: '#ffd21f', n: 16 }); }
      }
    }

    function step(dt, targetX) {
      if (s.state !== 'run') return;
      s.t += dt;
      // move the squad toward where the player is dragging (fast, but not instant)
      const tx = Math.max(-ROAD + 0.3, Math.min(ROAD - 0.3, targetX));
      const maxMove = 14 * dt;
      s.x += Math.max(-maxMove, Math.min(maxMove, tx - s.x));
      s.d += s.speed * dt;
      spawn();

      for (const g of s.gates) g.z -= s.speed * dt;
      for (const e of s.enemies) e.z -= (s.speed + e.run) * dt;
      if (s.boss) {
        s.boss.z = Math.max(SQ_Z + 1.4, s.boss.z - s.speed * 0.55 * dt);
        // the boss keeps calling in small groups of runners
        s.boss.call = (s.boss.call ?? 1.5) - dt;
        if (s.boss.call <= 0 && s.boss.hp > 0) {
          s.boss.call = D.bossMinions;
          const n = 3 + Math.floor(s.level * 0.8), cx = (rng() * 2 - 1) * 1.8;
          for (let k = 0; k < n; k++) s.enemies.push({ type: 'enemy', x: Math.max(-2.8, Math.min(2.8, cx + (rng() - 0.5) * 1.6)), z: s.boss.z + 1 + rng() * 3, hp: 1 + s.level * D.hpLevel, maxHp: 1 + s.level * D.hpLevel, run: 1.5 + rng(), kill: 1, size: 1 });
        }
      }

      // shooting
      s.fireT -= dt;
      while (s.fireT <= 0) { fire(); s.fireT += GUNS[s.tier].every * s.rateMult; }
      for (const b of s.bullets) {
        const z0 = b.z, z1 = b.z + BULLET_SPEED * dt;
        b.x += b.vx * dt; b.life -= dt;
        // nearest thing this bullet passes through
        let best = null, bz = Infinity;
        for (const e of s.enemies) {
          if (e.dead || e.z < z0 - 0.4 || e.z > z1 + 0.4) continue;
          if (Math.abs(e.x - b.x) < 0.28 * e.size && e.z < bz) { best = e; bz = e.z; }
        }
        for (const g of s.gates) {
          if (g.used || g.z < z0 || g.z > z1 || b.x < g.x0 || b.x > g.x1) continue;
          if (g.z < bz) { best = g; bz = g.z; }
        }
        if (s.boss && s.boss.z >= z0 - 0.5 && s.boss.z <= z1 + 0.5 && Math.abs(b.x) < 1.3 && s.boss.z < bz) { best = s.boss; bz = s.boss.z; }
        if (best) {
          b.life = 0;
          if (best === s.boss) { s.boss.hp -= b.dmg; }
          else if (best.type === 'gate') hitGate(best, b);
          else damageEnemy(best, b.dmg);
          if (b.splash) {
            for (const e of s.enemies) if (!e.dead && e !== best && Math.hypot(e.x - b.x, e.z - bz) < b.splash) damageEnemy(e, b.dmg * 0.6);
            s.fx.push({ kind: 'boom', x: b.x, z: bz });
          }
        }
        b.z = z1;
      }
      s.bullets = s.bullets.filter((b) => b.life > 0 && b.z < SPAWN);

      // gates: the one the squad's centre is in applies when it reaches the squad
      for (const g of s.gates) {
        if (g.used || g.z > SQ_Z) continue;
        for (const o of s.gates) if (o.row === g.row) o.used = true;
        const mine = s.gates.find((o) => o.row === g.row && s.x >= o.x0 - 0.08 && s.x <= o.x1 + 0.08);
        if (!mine) continue;
        if (mine.kind === 'troop') { s.count = Math.min(MAX_TROOPS, Math.max(0, s.count + mine.val)); event('gate', { val: mine.val }); }
        else if (mine.kind === 'mult') { s.count = Math.min(MAX_TROOPS, s.count * mine.val); event('gate', { mult: mine.val }); }
        else if (mine.kind === 'weapon') {
          if (mine.lock <= 0 && s.tier < GUNS.length - 1) { s.tier++; event('weapon', { tier: s.tier }); }
          else event('locked', {});
        }
      }
      s.gates = s.gates.filter((g) => g.z > -6);

      // enemies that reach the squad: only those that touch a soldier fight, one for one
      if (s.enemies.some((e) => !e.dead && !e.passed && e.z <= SQ_Z + 0.3)) {
        const xs = [];
        for (let i = 0; i < Math.min(s.count, MAX_DRAWN); i++) xs.push(s.soldierPos(i)[0]);
        for (const e of s.enemies) {
          if (e.dead || e.passed || e.z > SQ_Z + 0.3) continue;
          const reach = 0.3 * e.size;
          if (xs.some((x) => Math.abs(x - e.x) < reach)) {
            const lost = Math.min(s.count, e.kill);
            s.count -= lost; e.dead = true;
            event('hit', { lost });
            s.fx.push({ kind: 'pop', x: e.x, z: SQ_Z, color: '#2f8bff', n: 6 });
          } else {
            // got past without being shot: costs hearts
            e.passed = true;
            const dmg = e.brute ? 3 : 1;
            s.health = Math.max(0, s.health - dmg); s.escaped++;
            event('escape', { dmg, x: e.x });
          }
        }
      }
      s.enemies = s.enemies.filter((e) => !e.dead && e.z > -6);

      // the boss stomps on the front line until it falls
      if (s.boss && s.boss.hp > 0 && s.boss.z <= SQ_Z + 1.5) {
        s.bossAtk -= dt;
        if (s.bossAtk <= 0) {
          s.bossAtk = 0.7;
          const lost = Math.min(s.count, Math.max(2, Math.round(s.count * 0.15)));
          s.count -= lost; event('hit', { lost, boss: true });
        }
      }
      if (s.boss && s.boss.hp <= 0) {
        s.state = 'won';
        reward(30 + s.level * 8);
        s.fx.push({ kind: 'boom', x: 0, z: s.boss.z, big: true });
      } else if (s.count <= 0) {
        s.count = 0; s.state = 'lost'; s.reason = 'overrun';
      } else if (s.health <= 0) {
        s.state = 'lost'; s.reason = 'breached';
      }
    }

    s.step = step;
    s.progress = () => Math.min(1, s.d / (s.bossT - SPAWN * 0.6));
    return s;
  }

  const api = { D, ROAD, SQ_Z, SPAWN, GUNS, UPGRADES, MAX_DRAWN, startTroops, startHealth, makeLevel, createSim };
  root.SquadSim = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
