// Plays Crowd Run automatically to check every level can be beaten with upgrades
// a player would have earned by then. Run: node tests/squad-bot.js
const { createSim, UPGRADES, GUNS, SQ_Z } = require('../games/squad-sim.js');

function seeded(seed) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// A sensible player: head for the best gate of the next row, otherwise aim at the enemies.
function policy(s) {
  const rows = {};
  for (const g of s.gates) if (!g.used && g.z > SQ_Z && g.z < 70) (rows[g.row] = rows[g.row] || []).push(g);
  const near = Object.values(rows).sort((a, b) => a[0].z - b[0].z)[0];
  if (near) {
    const score = (g) => {
      if (g.kind === 'troop') return s.count + g.val;
      if (g.kind === 'mult') return s.count * g.val;
      if (s.tier >= GUNS.length - 1) return -1;
      // worth it if the lock is open, or will open before we get there while we aim at it
      const timeLeft = (g.z - SQ_Z) / s.speed;
      const dps = (Math.min(s.count, 10) * GUNS[s.tier].dmg * s.dmgMult * Math.min(5, Math.max(1, (s.count / Math.min(s.count, 10)) ** 0.35)) * (GUNS[s.tier].pellets ? 1.5 : 1)) / (GUNS[s.tier].every * s.rateMult);
      return g.lock <= dps * timeLeft * 0.8 ? s.count * 1.35 + 8 : -1;
    };
    const best = near.slice().sort((a, b) => score(b) - score(a))[0];
    const urgent = s.enemies.some((e) => !e.passed && e.z > SQ_Z && e.z < 14);
    if (!urgent && (near[0].z < 45 || score(best) > s.count)) return (best.x0 + best.x1) / 2;
  }
  // cover the enemy that will reach the line soonest, so none slip past
  const foes = s.enemies.filter((e) => !e.passed && e.z > SQ_Z && e.z < 60).sort((a, b) => a.z - b.z);
  if (foes.length) return foes[0].x;
  return 0;
}

function play(level, upg, seed) {
  const s = createSim(level, upg, seeded(seed));
  for (let i = 0; i < 30 * 240 && s.state === 'run'; i++) s.step(1 / 30, policy(s));
  return s;
}

function buy(upg, coins) {
  // spend on whatever is cheapest next, with the armory when affordable
  for (;;) {
    const opts = Object.entries(UPGRADES).filter(([k, u]) => (upg[k] || 0) < u.max).map(([k, u]) => [k, u.cost(upg[k] || 0)]);
    opts.sort((a, b) => a[1] - b[1]);
    const pick = opts.find(([k]) => k === 'weapon' && opts.find((o) => o[0] === k)[1] <= coins) || opts[0];
    if (!pick || pick[1] > coins) return coins;
    coins -= pick[1]; upg[pick[0]] = (upg[pick[0]] || 0) + 1;
  }
}

const LEVELS = +process.argv[2] || 30;
const worst = {};
for (const seed of [1, 2, 3]) {
  const upg = {}; let coins = 0, line = [];
  for (let level = 1; level <= LEVELS; level++) {
    let tries = 0, s;
    do { tries++; s = play(level, upg, seed * 1000 + level * 7 + tries); coins += s.coins; coins = buy(upg, coins); } while (s.state !== 'won' && tries < 40);
    line.push(s.state === 'won' ? tries : 'X');
    worst[level] = Math.max(worst[level] || 0, s.state === 'won' ? tries : 99);
  }
  console.log(`player ${seed}: tries per level ${line.join(' ')} | upgrades ${JSON.stringify(upg)}`);
}
console.log('most tries needed per level:', Object.values(worst).join(' '));
