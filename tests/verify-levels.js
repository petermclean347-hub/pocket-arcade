// Run from the repo root: node tests/verify-levels.js .
// Builds many levels per game and proves each one is beatable.
const fs = require('fs'), vm = require('vm'), dir = process.argv[2];
const games = {};
const ctx = { window: {}, console, Math, performance: { now: () => Date.now() } };
ctx.window.Arcade = { register: (id, g) => (games[id] = g), store: { get: (k, d) => d, set() {}, del() {} }, el() {}, overlay() {}, toast() {}, buzz() {} };
vm.createContext(ctx);
for (const f of ['parking', 'pour', 'triples', 'crowd']) vm.runInContext(fs.readFileSync(`${dir}/games/${f}.js`, 'utf8'), ctx);
let fails = 0;
const report = (name, ok, total, extra = '') => { console.log(`${name}: ${ok}/${total} winnable ${extra}`); if (ok !== total) fails++; };

// Parking: play it like a person would: keep driving out any car with a clear path, never bumping
{ const { generate, cellsOf, pathOf } = games.parking._test; let ok = 0, total = 0, maxCars = 0;
  for (let level = 1; level <= 30; level++) for (let k = 0; k < 40; k++) {
    const { N, cars } = generate(level); total++; maxCars = Math.max(maxCars, cars.length);
    let left = cars.slice(), progress = true;
    while (left.length && progress) {
      progress = false;
      for (const c of left) {
        const occ = new Set(); left.forEach((o) => o !== c && cellsOf(o).forEach(([a, b]) => occ.add(a * 100 + b)));
        if (!pathOf(c, N).some(([a, b]) => occ.has(a * 100 + b))) { left = left.filter((o) => o !== c); progress = true; break; }
      }
    }
    if (!left.length) ok++;
  }
  report('Parking  (levels 1-30, 0 bumps)', ok, total, `· up to ${maxCars} cars`); }

// Pour: the generator only returns layouts its solver finished; double-check with a fresh solve
{ const { generate, solvable } = games.pour._test; let ok = 0, total = 0, t0 = Date.now(), slow = 0;
  for (let level = 1; level <= 30; level += 1) for (let k = 0; k < 6; k++) {
    const s = Date.now(); const tubes = generate(level); slow = Math.max(slow, Date.now() - s); total++;
    if (solvable(tubes.map((t) => t.slice()))) ok++;
  }
  report('Pour     (levels 1-30)', ok, total, `· slowest level took ${slow} ms to build`); }

// Triples: actually play it greedily with the tray rules (7 slots, no helpers)
{ const { generate, blocks } = games.triples._test; let ok = 0, total = 0;
  const play = (tiles) => {
    // Search: any order of picks that never fills the tray. Uses the guaranteed order check first.
    const live = tiles.slice(); let tray = [];
    const key = () => live.map((t) => t.id).sort().join(',') + '|' + tray.slice().sort().join(',');
    const seen = new Set(); let nodes = 0;
    const dfs = () => {
      if (!live.length && !tray.length) return true;
      if (++nodes > 200000) return false;
      const k = key(); if (seen.has(k)) return false; seen.add(k);
      const free = live.filter((t) => !live.some((o) => blocks(o, t)));
      // try picks that complete or extend a pair first
      free.sort((a, b) => tray.filter((x) => x === b.icon).length - tray.filter((x) => x === a.icon).length);
      for (const t of free) {
        const before = tray.slice();
        live.splice(live.indexOf(t), 1); tray.push(t.icon);
        if (tray.filter((x) => x === t.icon).length === 3) tray = tray.filter((x) => x !== t.icon);
        if (tray.length < 7 && dfs()) return true;
        tray = before; live.push(t);
      }
      return false;
    };
    return dfs();
  };
  for (let level = 1; level <= 20; level++) for (let k = 0; k < 15; k++) { total++; if (play(generate(level))) ok++; }
  report('Triples  (levels 1-20, no helpers)', ok, total); }

// Crowd Run: pick the better gate each row, dodge side groups, take walls: must beat the boss
{ const { generate, apply } = games.crowd._test; let ok = 0, total = 0, margin = 1e9;
  for (let level = 1; level <= 40; level++) for (let k = 0; k < 50; k++) {
    const tr = generate(level); total++;
    let n = 1; const ev = [...tr.gates.map((g) => ({ z: g.z, g })), ...tr.enemies.map((e) => ({ z: e.z, e }))].sort((a, b) => a.z - b.z);
    let dead = false;
    for (const x of ev) {
      if (x.g) n = Math.max(apply(n, x.g.ops[0]), apply(n, x.g.ops[1]));
      else if (x.e.full) n -= x.e.n;
      if (n <= 0) { dead = true; break; }
    }
    if (!dead && n > tr.boss) { ok++; margin = Math.min(margin, n - tr.boss); }
  }
  report('Crowd    (levels 1-40)', ok, total, `· tightest win margin ${margin}`); }
process.exit(fails ? 1 : 0);
