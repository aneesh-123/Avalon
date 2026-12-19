/**
 * compare-shots.js — For each before-N-x.png / after-N-x.png pair in a folder,
 * prints "after-N-x.png <percent of pixels that changed>", one line per pair.
 * The factory uses it to warn when a before and after look the same.
 *
 *   node scripts/compare-shots.js /tmp/shots
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const dir = process.argv[2];
for (const f of fs.readdirSync(dir).filter(f => /^after-.*\.png$/.test(f)).sort()) {
  const b = path.join(dir, 'before-' + f.slice(6));
  let pct = 100;
  try {
    const A = PNG.sync.read(fs.readFileSync(path.join(dir, f)));
    const B = PNG.sync.read(fs.readFileSync(b));
    if (A.width === B.width && A.height === B.height) {
      let diff = 0;
      for (let i = 0; i < A.data.length; i += 4) {
        if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 24) diff++;
      }
      pct = (100 * diff) / (A.width * A.height);
    }
  } catch { /* a missing or unreadable picture counts as changed */ }
  console.log(`${f} ${pct.toFixed(2)}`);
}
