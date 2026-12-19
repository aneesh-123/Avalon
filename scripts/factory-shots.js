/**
 * factory-shots.js — Takes phone-sized screenshots of a running server from a
 * list of screens, for the idea factory's before/after pictures.
 *
 * The factory workflow runs it twice with the same list: once against main
 * ("before") and once against the idea's branch ("after"), so the two sets
 * show exactly the same screens.
 *
 * Usage:
 *   node scripts/factory-shots.js --spec=.factory/shots.json --url=http://127.0.0.1:4001 \
 *        --out=/tmp/shots --prefix=before
 *
 * shots.json is a list (at most 4) of:
 *   { "name": "avalon-home", "path": "/",
 *     "steps": [ { "click": "#pick-avalon" }, { "waitFor": "#screen-home.active" },
 *                { "fill": ["#create-name-input", "Sam"] }, { "wait": 500 } ],
 *     "width": 390, "height": 844, "fullPage": false }
 *
 * Instead of writing steps, a shot can name a ready-made screen with
 * "screen" (steps, if any, run after it):
 *   picker, avalon-home, avalon-create, avalon-lobby, avalon-tutorial,
 *   avalon-game (a real 5-player game with 4 bots, you're a player; roles
 *   are random), imposter-home, imposter-create, trivia-home, trivia-lobby,
 *   council-home
 *   e.g. { "name": "game-table", "screen": "avalon-game" }
 *
 * A step that fails doesn't stop the run: the screenshot is still taken, so
 * "before" pictures of a screen that only exists after the change come out as
 * whatever the old app shows instead.
 */

const fs = require('fs');
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));

const AV_HOME = [{ click: '#pick-avalon' }, { waitFor: '#screen-home.active' }];
const AV_LOBBY = [...AV_HOME, { click: '#btn-create' }, { click: '#pc-confirm-btn' }, { click: '#split-confirm-btn' },
  { click: '#roles-confirm-btn' }, { fill: ['#create-name-input', 'Sam'] }, { click: '#create-submit-btn' }, { waitFor: '#screen-lobby.active' }];
const SCREENS = {
  picker: [],
  'avalon-home': AV_HOME,
  'avalon-create': [...AV_HOME, { click: '#btn-create' }, { waitFor: '#screen-create.active' }],
  'avalon-lobby': AV_LOBBY,
  'avalon-tutorial': [...AV_HOME, { click: '#btn-tutorial' }, { waitFor: '#screen-tutorial.active' }],
  'imposter-home': [{ click: '#pick-imposter' }, { waitFor: '#screen-imp-home.active' }],
  'imposter-create': [{ click: '#pick-imposter' }, { click: '#imp-btn-create' }, { waitFor: '#screen-imp-create.active' }],
  'trivia-home': [{ click: '#pick-trivia' }, { waitFor: '#screen-triv-home.active' }],
  'trivia-lobby': [{ click: '#pick-trivia' }, { click: '#triv-btn-create' }, { fill: ['#triv-create-name', 'Sam'] },
    { click: '#triv-create-submit' }, { waitFor: '#screen-triv-lobby.active' }],
  'council-home': [{ goto: '/?game=council' }, { click: '#pick-council' }, { waitFor: '#screen-cn-home.active' }],
};

// avalon-game: 4 headless bots make a room (spawn-bots), this page joins as the 5th
// player, readies up and taps past its role card. The game then waits on
// this page's votes, so the table holds still for the picture.
async function avalonGame(page, base) {
  const env = { ...process.env, BOTS_HEADLESS: '1' };
  const bots = spawn('node', [path.join(__dirname, 'spawn-bots.js'), '--players=5', '--seats-for-you=1',
    '--name-prefix=ShotBot', `--url=${base}`], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const code = await new Promise((resolve, reject) => {
    let out = '';
    const t = setTimeout(() => reject(new Error('bots never made a room')), 60000);
    bots.stdout.on('data', d => {
      out += d;
      const m = /join room ([A-Z0-9]{4,6})/.exec(out);
      if (m) { clearTimeout(t); resolve(m[1]); }
    });
  });
  await page.click('#pick-avalon');
  await page.click('#btn-join-screen');
  await page.fill('#join-code-input', code);
  await page.fill('#join-name-input', 'Sam');
  await page.click('#join-submit-btn');
  await page.waitForSelector('#screen-lobby.active', { timeout: 10000 });
  await page.waitForSelector('#ready-btn:not([style*="display: none"])', { timeout: 20000 }).catch(() => {});
  await page.click('#ready-btn', { timeout: 5000 }).catch(() => {});
  await page.waitForSelector('#screen-placard.active', { timeout: 30000 });
  const begin = page.locator('#begin-game-btn');
  for (let i = 0; i < 20 && !(await page.locator('#screen-game.active').count()); i++) {
    if (await begin.isVisible().catch(() => false)) await begin.click().catch(() => {});
    await page.waitForTimeout(1000);
  }
  await page.waitForSelector('#screen-game.active', { timeout: 15000 });
  await page.waitForTimeout(1500);
  return bots;
}

(async () => {
  const spec = JSON.parse(fs.readFileSync(args.spec, 'utf8'));
  const shots = (Array.isArray(spec) ? spec : spec.shots || []).slice(0, 4);
  const base = String(args.url).replace(/\/+$/, '');
  fs.mkdirSync(args.out, { recursive: true });

  const launch = { headless: true };
  if (process.env.BOTS_CHROMIUM_PATH) { launch.executablePath = process.env.BOTS_CHROMIUM_PATH; launch.args = ['--no-sandbox']; }
  const browser = await chromium.launch(launch);

  for (const [i, s] of shots.entries()) {
    const name = String(s.name || `screen-${i + 1}`).replace(/[^a-z0-9-]+/gi, '-').slice(0, 40);
    const context = await browser.newContext({
      viewport: { width: s.width || 390, height: s.height || 844 },
      deviceScaleFactor: 2, isMobile: (s.width || 390) < 700, hasTouch: true,
    });
    await context.route('**/api/visit', r => r.fulfill({ status: 204 }));
    const page = await context.newPage();
    let bots = null;
    try {
      await page.goto(base + (s.path || '/'), { waitUntil: 'load', timeout: 30000 });
      if (s.screen === 'avalon-game') {
        try { bots = await avalonGame(page, base); } catch (e) { console.log(`  (${name}: couldn't start a game: ${e.message.split('\n')[0]})`); }
      }
      for (const step of [...(SCREENS[s.screen] || []), ...(s.steps || [])]) {
        try {
          if (step.goto) await page.goto(base + step.goto, { waitUntil: 'load', timeout: 30000 });
          else if (step.click) await page.click(step.click, { timeout: 5000 });
          else if (step.fill) await page.fill(step.fill[0], String(step.fill[1]), { timeout: 5000 });
          else if (step.waitFor) await page.waitForSelector(step.waitFor, { timeout: 8000 });
          else if (step.wait) await page.waitForTimeout(Math.min(Number(step.wait) || 0, 5000));
          else if (step.eval) await page.evaluate(step.eval);
        } catch (e) {
          console.log(`  (${name}: step ${JSON.stringify(step)} didn't work here: ${e.message.split('\n')[0]})`);
        }
      }
      await page.waitForTimeout(600);
      const file = path.join(args.out, `${args.prefix}-${i + 1}-${name}.png`);
      await page.screenshot({ path: file, fullPage: !!s.fullPage });
      console.log(`✓ ${file}`);
    } catch (e) {
      console.log(`✗ ${name}: ${e.message.split('\n')[0]}`);
    }
    if (bots) bots.kill('SIGINT');
    await context.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
