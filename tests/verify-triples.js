// Run from the repo root: node tests/verify-triples.js .
const fs = require('fs'), vm = require('vm'), dir = process.argv[2];
const games = {}; const ctx = { window: {}, console, Math };
ctx.window.Arcade = { register: (id, g) => (games[id] = g), store: { get: (k, d) => d, set() {}, del() {} }, el() {}, overlay() {}, toast() {}, buzz() {} };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(`${dir}/games/triples.js`, 'utf8'), ctx);
const { generate, blocks, assignSolvable } = games.triples._test;
// Replay the order with the real game rules: only uncovered tiles, 7-slot tray, three alike vanish
function replay(tiles, ids) {
  const live = tiles.slice(); let tray = [], maxTray = 0;
  for (const id of ids) {
    const t = live.find((x) => x.id === id);
    if (live.some((o) => blocks(o, t))) return 'tapped a covered tile';
    live.splice(live.indexOf(t), 1); tray.push(t.icon);
    if (tray.filter((x) => x === t.icon).length === 3) tray = tray.filter((x) => x !== t.icon);
    maxTray = Math.max(maxTray, tray.length);
    if (tray.length >= 7) return 'tray filled';
  }
  return live.length || tray.length ? 'tiles left over' : 'win (tray peaked at ' + maxTray + ')';
}
let ok = 0, total = 0; const peaks = {};
for (let level = 1; level <= 40; level++) for (let k = 0; k < 100; k++) {
  const tiles = generate(level); total++;
  const r = replay(tiles, tiles.winningOrder);
  if (r.startsWith('win')) ok++; else console.log('level', level, r);
  peaks[r] = (peaks[r] || 0) + 1;
}
console.log(`Triples (levels 1-40): ${ok}/${total} winnable`, peaks);
// Shuffle helper mid-game: tray holding pairs/singles, reassign remaining board, replay
let sok = 0, stotal = 0;
for (let k = 0; k < 500; k++) {
  const tiles = generate(1 + (k % 20)); let live = tiles.slice(); const tray = [];
  // play a few random legal taps without clearing, keeping the tray at most 5 with no triple
  for (let s = 0; s < 4; s++) {
    const free = live.filter((t) => !live.some((o) => blocks(o, t)));
    const t = free.find((f) => tray.filter((x) => x.icon === f.icon).length < 2); if (!t) break;
    live.splice(live.indexOf(t), 1); tray.push({ icon: t.icon });
  }
  const order = assignSolvable(live, live.map((t) => t.icon), tray);
  let tr = tray.map((x) => x.icon), bad = false;
  for (const t of order) { tr.push(t.icon); if (tr.filter((x) => x === t.icon).length === 3) tr = tr.filter((x) => x !== t.icon); if (tr.length >= 7) { bad = true; break; } }
  stotal++; if (!bad && !tr.length) sok++;
}
console.log(`Triples shuffle helper: ${sok}/${stotal} leave a winnable board`);
