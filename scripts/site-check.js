/**
 * site-check.js — Opens the site in a real (headless) browser the way a player
 * would, and fails if anything is broken.
 *
 *   1. Waits for the server to answer /ping (a sleeping Render free server can
 *      take a minute to wake up).
 *   2. Loads each game's landing page and home screen on a phone-sized screen,
 *      failing on any JavaScript error.
 *   3. With --full-game, plays one whole 5-player Avalon game with headless
 *      bots (scripts/spawn-bots.js) and fails if it never reaches game over.
 *
 * The jest suites test the server; this is the only check that runs the real
 * client code in a browser. CI runs it on every push and the nightly workflow
 * runs it against the live site.
 *
 * Usage:
 *   node scripts/site-check.js --url=http://127.0.0.1:4123 [--full-game] [--wake=180]
 *   node scripts/site-check.js --serve [--full-game]   # boots server.js itself
 *
 * In this repo's cloud container, set BOTS_CHROMIUM_PATH to a full chromium.
 */

const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const ROOT = path.join(__dirname, '..');
const WAKE_SECS = parseInt(args.wake || '180', 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let BASE = String(args.url || '').replace(/\/+$/, '');
let server;

function bootServer() {
  const port = String(args.port || 4124);
  BASE = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env, PORT: port,
      SUPABASE_URL: process.env.SUPABASE_URL || 'http://127.0.0.1:9',
      SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_KEY || 'site-check-dummy-key',
    },
    stdio: 'ignore',   // the database is unreachable on purpose; its errors are noise
  });
}

async function waitForPing() {
  const deadline = Date.now() + WAKE_SECS * 1000;
  let tries = 0;
  while (Date.now() < deadline) {
    tries++;
    try {
      const res = await fetch(`${BASE}/ping`, { signal: AbortSignal.timeout(20000) });
      if (res.ok) { console.log(`✓ server answered /ping (try ${tries})`); return; }
    } catch { /* still waking */ }
    await sleep(3000);
  }
  throw new Error(`${BASE} did not answer /ping within ${WAKE_SECS}s`);
}

// Each game: how to reach its home screen, and what must be on show there.
const GAMES = [
  { name: 'Game picker',  url: '/',                screen: '#screen-picker' },
  { name: 'Avalon',       url: '/', click: '#pick-avalon',   screen: '#screen-home' },
  { name: 'Avalon tutorial', url: '/?play=avalon&tutorial=1', screen: '#screen-tutorial' },
  { name: 'Imposter',     url: '/', click: '#pick-imposter', screen: '#screen-imp-home' },
  { name: 'Trivia Night', url: '/', click: '#pick-trivia',   screen: '#screen-triv-home' },
  { name: 'The Council',  url: '/?game=council', click: '#pick-council', screen: '#screen-cn-home' },
];
const PAGES = ['/avalon', '/imposter', '/trivia'];

async function checkScreens(browser) {
  const failures = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // Don't count this check as a visitor on the owner's admin page.
  await context.route('**/api/visit', r => r.fulfill({ status: 204 }));

  for (const p of PAGES) {
    const res = await fetch(BASE + p);
    if (res.ok) console.log(`✓ ${p} page loads`);
    else failures.push(`${p} page answered ${res.status}`);
  }

  for (const g of GAMES) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.goto(BASE + g.url, { waitUntil: 'load', timeout: 60000 });
      if (g.click) await page.click(g.click, { timeout: 10000 });
      await page.waitForSelector(`${g.screen}.active`, { timeout: 10000 });
      await sleep(500);   // let late scripts throw, if they're going to
      if (errors.length) failures.push(`${g.name}: JavaScript error: ${errors[0]}`);
      else console.log(`✓ ${g.name} opens with no errors`);
    } catch (e) {
      failures.push(`${g.name}: ${e.message.split('\n')[0]}${errors.length ? ` (JavaScript error: ${errors[0]})` : ''}`);
    }
    await page.close();
  }
  await context.close();
  return failures;
}

function playFullGame() {
  return new Promise(resolve => {
    console.log('… playing a full 5-player Avalon game with bots');
    const child = spawn(process.execPath, [
      path.join(__dirname, 'spawn-bots.js'),
      `--url=${BASE}`, '--players=5', '--seats-for-you=0',
      '--until-game-over=420', '--name-prefix=NightlyBot',
    ], { env: { ...process.env, BOTS_HEADLESS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    child.on('exit', code => {
      if (code === 0) { console.log('✓ Avalon played start to finish'); resolve([]); }
      else { console.log(log.split('\n').slice(-25).join('\n')); resolve(['Avalon bot game did not reach the end']); }
    });
  });
}

(async () => {
  if (args.serve) bootServer();
  if (!BASE) throw new Error('Pass --url=https://your-site or --serve');
  console.log(`Checking ${BASE}`);
  await waitForPing();

  const launch = { headless: true };
  if (process.env.BOTS_CHROMIUM_PATH) {
    launch.executablePath = process.env.BOTS_CHROMIUM_PATH;
    launch.args = ['--no-sandbox'];
  }
  const browser = await chromium.launch(launch);
  const failures = await checkScreens(browser);
  await browser.close();
  if (args['full-game']) failures.push(...await playFullGame());

  if (failures.length) {
    console.log(`\n✗ ${failures.length} problem(s):`);
    failures.forEach(f => console.log(`  - ${f}`));
    process.exitCode = 1;
  } else {
    console.log('\n✓ Everything checked out.');
  }
})().catch(e => { console.error('✗', e.message); process.exitCode = 1; })
  .finally(() => { if (server) server.kill(); });
