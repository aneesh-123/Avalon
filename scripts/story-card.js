/**
 * story-card.js — Draws one change's whole story as a single picture, for the
 * owner to post: the feedback, the Ingester handing it on, the Builder's
 * work, the before/after, the owner's approval and the Tester. The factory
 * saves one at each step to the factory-screenshots branch (save-proof.sh).
 *
 *   FACTORY_GITHUB_TOKEN=… node scripts/story-card.js --issue=19 --out=/tmp/story.png
 *
 * Uses only what is already public on GitHub (the Ingester's neutral wording),
 * never a player's own words.
 */
const fs = require('fs');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const LOOK = {
  players: ['👥', '#5b8def', 'Players'], ingester: ['🧠', '#c9a96e', 'Ingester'], builder: ['🔨', '#9b7cf0', 'Builder'],
  me: ['👑', '#e8d5a8', 'Owner'], tester: ['🧪', '#5fd38a', 'Tester'],
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = t => { const m = String(t || '').match(/[^.!?]+[.!?]+/g) || [String(t || '')]; const o = m.slice(0, 2).join('').trim(); return o.length > 240 ? m[0].trim() : o; };

function html(r) {
  const step = (id, text) => { const [f, c, n] = LOOK[id];
    return `<div class="step ${id === 'me' ? 'me' : ''}"><div class="av" style="--c:${c}">${f}</div><div class="bub" style="--c:${c}"><div class="who">${n}</div><div class="say">${text}</div></div></div>`; };
  const S = [];
  S.push(step('players', r.from === 'owner' ? 'An idea 💡' : 'Feedback from a player 💬'));
  S.push(step('ingester', `Real idea. Builder, yours: <i>${esc(r.ask || r.title)}</i>`));
  S.push(step('builder', 'On it 🛠️'));
  if (r.resultAt) S.push(step('builder', `${esc(short(r.summary) || 'Done.')}${r.tests === 'pass' ? ' <b>All tests pass ✅</b>' : ''}`));
  if (['shipping', 'live'].includes(r.stage)) S.push(step('me', 'Approved ✅ Ship it'));
  if (r.stage === 'shipping') S.push(step('tester', 'Running every test and a full bot game first… 🧪'));
  if (r.stage === 'live') S.push(step('tester', 'All green. It’s live 🚀'));
  if (r.stage === 'review') S.push(step('me', 'Looking at the before and after… 👀'));
  const p = (r.pictures || [])[0];
  const ba = p ? `<div class="ba"><figure><figcaption>BEFORE</figcaption><img src="${esc(p.before)}"></figure><figure><figcaption>AFTER</figcaption><img src="${esc(p.after)}"></figure></div>` : '';
  const STAGE = { building: 'Building', review: 'Waiting for approval', shipping: 'Shipping', live: 'Live', stuck: 'Needs the owner', waiting: 'Queued', dropped: 'Rejected' };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; } body { margin: 0; width: 1080px; background: #0b0c12; color: #f3e6c8; font: 30px/1.35 -apple-system, system-ui, 'Segoe UI', sans-serif;
      background-image: radial-gradient(ellipse at 50% -10%, #c9a96e30, transparent 60%); }
    .wrap { padding: 56px 60px 48px; }
    .k { color: #c9a96e; font-weight: 900; letter-spacing: .2em; font-size: 24px; }
    h1 { margin: 10px 0 6px; font-size: 54px; line-height: 1.1; color: #fff3d6; }
    .st { display: inline-block; margin-top: 8px; background: #c9a96e; color: #12100a; font-weight: 900; border-radius: 999px; padding: 6px 20px; font-size: 26px; }
    .step { display: flex; gap: 18px; align-items: flex-end; margin-top: 26px; } .step.me { flex-direction: row-reverse; }
    .av { flex: none; width: 78px; height: 78px; border-radius: 50%; display: grid; place-items: center; font-size: 40px; border: 4px solid var(--c); background: radial-gradient(circle at 35% 30%, var(--c), #0b0c12 120%); }
    .bub { max-width: 780px; background: #1d202b; border: 3px solid var(--c); border-radius: 28px 28px 28px 10px; padding: 14px 22px; }
    .step.me .bub { border-radius: 28px 28px 10px 28px; background: #2a2416; }
    .who { color: var(--c); font-weight: 900; font-size: 20px; letter-spacing: .08em; text-transform: uppercase; } .say { font-weight: 700; color: #fff3d6; }
    .ba { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 36px; } .ba figure { margin: 0; }
    figcaption { color: #c9a96e; font-weight: 900; letter-spacing: .1em; font-size: 24px; margin-bottom: 8px; }
    .ba img { width: 100%; border-radius: 18px; border: 3px solid #c9a96e66; display: block; }
    .foot { margin-top: 36px; color: #8f8268; font-weight: 700; font-size: 24px; display: flex; justify-content: space-between; }
  </style></head><body><div class="wrap">
    <div class="k">THE SOFTWARE FACTORY</div><h1>${esc(r.title)}</h1><span class="st">${STAGE[r.stage] || esc(r.status)}</span>
    ${S.join('')}${ba}
    <div class="foot"><span>Players ask · AI agents build · I approve</span><span>${new Date().toISOString().slice(0, 10)}</span></div>
  </div></body></html>`;
}

(async () => {
  const { floor } = require('../server/factory');
  const d = await floor();
  if (!d.ok) throw new Error(d.error || 'factory off');
  const r = d.requests.find(x => x.number === Number(args.issue));
  if (!r) throw new Error(`No factory request #${args.issue}`);
  const launch = { headless: true };
  if (process.env.BOTS_CHROMIUM_PATH) { launch.executablePath = process.env.BOTS_CHROMIUM_PATH; launch.args = ['--no-sandbox']; }
  const b = await chromium.launch(launch);
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.setContent(html(r), { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(500);
  await p.screenshot({ path: args.out, fullPage: true });
  await b.close();
  if (args.json) fs.writeFileSync(args.json, JSON.stringify({ stage: r.stage, title: r.title }));
  console.log(`✓ ${args.out} (${r.stage})`);
})().catch(e => { console.error(e.message); process.exit(1); });
