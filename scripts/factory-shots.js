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
 * A step that fails doesn't stop the run: the screenshot is still taken, so
 * "before" pictures of a screen that only exists after the change come out as
 * whatever the old app shows instead.
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));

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
    try {
      await page.goto(base + (s.path || '/'), { waitUntil: 'load', timeout: 30000 });
      for (const step of s.steps || []) {
        try {
          if (step.click) await page.click(step.click, { timeout: 5000 });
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
    await context.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
