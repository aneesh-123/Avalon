// The idea factory's admin routes: password-only, and they turn the owner's
// words into GitHub issues and the exact replies the workflow listens for.

const http    = require('http');
const express = require('express');
const { registerSiteRoutes } = require('../server/site');
const factory = require('../server/factory');
const metrics = require('../server/metrics');
const { execFileSync } = require('child_process');

// Opens a sealed payload the way the ingester workflow does.
const open = payload => JSON.parse(execFileSync(process.execPath, [require.resolve('../scripts/open-feedback.js')],
  { input: JSON.stringify(payload), env: { ...process.env, FACTORY_FEEDBACK_KEY: 'test-key' } })).words;

let server, base, calls, realFetch;
beforeAll(done => {
  const app = express();
  registerSiteRoutes(app);
  server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
  realFetch = global.fetch;
});
afterAll(done => { global.fetch = realFetch; server.close(done); });

// Stand-in for api.github.com: records every call, answers like GitHub would.
beforeEach(() => {
  process.env.ADMIN_PASSWORD = 'pw';
  process.env.FACTORY_GITHUB_TOKEN = 'tok';
  process.env.FACTORY_FEEDBACK_KEY = 'test-key';
  delete process.env.FACTORY_REPO;
  delete process.env.FACTORY_PLAYER_FEEDBACK;
  delete process.env.FACTORY_PLAYER_EVENTS_PER_DAY;
  factory._sent.day = ''; factory._sent.count = 0;
  calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : undefined, auth: opts.headers?.authorization });
    const ok = data => ({ ok: true, status: 200, json: async () => data });
    if (url.endsWith('/dispatches')) return { ok: true, status: 204, json: async () => { throw new Error('no body'); } };
    if (/\/issues\?labels=ingester-log/.test(url)) return ok([{ number: 50, comments: 2, html_url: 'log' }]);
    if (/\/issues\/50\/comments/.test(url)) return ok([{ created_at: 'a', body: 'first<!-- fid:abc123 -->' }, { created_at: 'b', body: 'second' }]);
    if (/\/issues\?labels=factory/.test(url)) return ok([
      { number: 4, title: '[Trivia agent] Fix the Mars question', state: 'open', labels: [{ name: 'factory' }, { name: 'agent:trivia' }, { name: 'from-player' }, { name: 'factory:waiting' }], html_url: 'u4', created_at: 't' },
      { number: 3, title: 'Idea: Bigger buttons', state: 'open', labels: [{ name: 'factory' }, { name: 'factory:ready' }], html_url: 'u3', created_at: 't' },
      { number: 2, title: 'Idea: Dark mode', state: 'closed', labels: [{ name: 'factory' }, { name: 'factory:shipped' }], html_url: 'u2', created_at: 't' },
      { number: 1, title: 'Idea: Nope', state: 'closed', labels: [{ name: 'factory' }], html_url: 'u1', created_at: 't' },
    ]);
    if (/\/issues\/7$/.test(url)) return ok({ number: 7, labels: [{ name: 'factory' }] });
    if (/\/issues\/8$/.test(url)) return ok({ number: 8, labels: [{ name: 'bug' }] });
    if (/\/issues\/7\/comments$/.test(url)) return ok({ id: 1 });
    return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
  };
});

function req(method, path, { body, pw = 'pw', headers: extra = {} } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { ...(pw ? { authorization: 'Basic ' + Buffer.from('a:' + pw).toString('base64') } : {}), ...extra };
    const r = http.request(base + path, { method, headers }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ status: res.statusCode, json: (() => { try { return JSON.parse(data); } catch { return null; } })() }));
    });
    r.on('error', reject);
    if (body !== undefined) { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(body)); } else r.end();
  });
}
// The test's own HTTP calls go through http.request, so only GitHub calls hit the fake fetch.

test('needs the admin password', async () => {
  expect((await req('POST', '/api/admin/ideas', { body: { text: 'Bigger buttons' }, pw: null })).status).toBe(401);
  expect((await req('POST', '/api/admin/ideas', { body: { text: 'Bigger buttons' }, pw: 'wrong' })).status).toBe(401);
  expect((await req('GET', '/api/admin/ideas', { pw: null })).status).toBe(401);
  expect(calls).toHaveLength(0);
});

test("the owner's idea goes to the ingester, marked as the owner's", async () => {
  const res = await req('POST', '/api/admin/ideas', { body: { text: 'Make the vote buttons bigger on phones', game: 'avalon' } });
  expect(res.status).toBe(200);
  const d = calls.find(c => c.url.endsWith('/repos/aneesh-123/Avalon/dispatches'));
  expect(d.auth).toBe('Bearer tok');
  expect(d.body.event_type).toBe('feedback');
  expect(d.body.client_payload).toMatchObject({ from: 'owner', game: 'avalon' });
  expect(open(d.body.client_payload)).toBe('Make the vote buttons bigger on phones');
});

test("a player's feedback is saved and forwarded raw, without their email", async () => {
  metrics._memory.feedback.length = 0;
  const res = await req('POST', '/api/feedback', { pw: null,
    body: { message: 'the reject button is too small', rating: 'down', game: 'avalon', contact: 'me@example.com' } });
  expect(res.status).toBe(200);
  await new Promise(r => setTimeout(r, 20));
  expect(metrics._memory.feedback[0]).toMatchObject({ message: 'the reject button is too small', contact: 'me@example.com' });
  const d = calls.find(c => c.url.endsWith('/dispatches'));
  expect(d.body.client_payload).toMatchObject({ from: 'player', game: 'avalon', rating: 'down' });
  expect(open(d.body.client_payload)).toBe('the reject button is too small');
  expect(JSON.stringify(d.body)).not.toContain('example.com');
  // The words travel sealed: nothing readable reaches GitHub.
  expect(JSON.stringify(d.body)).not.toContain('reject');
});

test('player forwarding stops at the daily cap, and can be switched off', async () => {
  process.env.FACTORY_PLAYER_EVENTS_PER_DAY = '2';
  for (let i = 0; i < 4; i++) await factory.forwardFeedback({ message: `idea ${i}` });
  expect(calls.filter(c => c.url.endsWith('/dispatches'))).toHaveLength(2);
  calls.length = 0;
  factory._sent.count = 0;
  process.env.FACTORY_PLAYER_FEEDBACK = 'off';
  expect(await factory.forwardFeedback({ message: 'hi there' })).toMatchObject({ skipped: 'off' });
  expect(calls).toHaveLength(0);
});

test('a GitHub outage never fails the player send', async () => {
  global.fetch = async () => { throw new Error('down'); };
  const res = await req('POST', '/api/feedback', { pw: null, body: { message: 'works anyway' } });
  expect(res.status).toBe(200);
});

test('refuses an empty idea, and says so when the token is missing', async () => {
  expect((await req('POST', '/api/admin/ideas', { body: { text: ' ' } })).status).toBe(400);
  delete process.env.FACTORY_FEEDBACK_KEY;
  const res = await req('POST', '/api/admin/ideas', { body: { text: 'Bigger buttons' } });
  expect(res.status).toBe(400);
  expect(res.json.error).toMatch(/FACTORY_GITHUB_TOKEN/);
  expect((await req('GET', '/api/admin/ideas')).json).toMatchObject({ enabled: false });
  expect(calls).toHaveLength(0);
});

test('lists ideas with a plain status', async () => {
  const res = await req('GET', '/api/admin/ideas');
  expect(res.json.ideas.map(i => [i.number, i.title, i.status])).toEqual([
    [4, 'Fix the Mars question', 'Waiting for you'],
    [3, 'Bigger buttons', 'Ready for your OK'],
    [2, 'Dark mode', 'Live'],
    [1, 'Nope', 'Discarded'],
  ]);
  expect(res.json.ideas[0]).toMatchObject({ agent: 'Trivia agent', fromPlayer: true });
});

test("shows the ingester's log, newest first, with the raw words from this server only", async () => {
  factory._recent.set('abc123', { id: 'abc123', message: 'raw player words' });
  const res2 = await req('GET', '/api/admin/ingester');
  expect(res2.json).toMatchObject({ ok: true, url: 'log', entries: [{ text: 'second', said: null }, { text: 'first', said: 'raw player words' }] });
});

test('ship, change and discard post the exact words the workflow listens for', async () => {
  expect((await req('POST', '/api/admin/ideas/7/ship')).status).toBe(200);
  expect((await req('POST', '/api/admin/ideas/7/change', { body: { text: 'make it blue' } })).status).toBe(200);
  expect((await req('POST', '/api/admin/ideas/7/discard')).status).toBe(200);
  expect((await req('POST', '/api/admin/ideas/7/build')).status).toBe(200);
  const said = calls.filter(c => c.url.endsWith('/issues/7/comments')).map(c => c.body.body);
  expect(said).toEqual(['ship it', 'change: make it blue', 'discard', 'build it']);
});

test('will not comment on an issue that is not an idea', async () => {
  const res = await req('POST', '/api/admin/ideas/8/ship');
  expect(res.status).toBe(400);
  expect(calls.some(c => c.url.endsWith('/comments'))).toBe(false);
  expect((await req('POST', '/api/admin/ideas/abc/ship')).status).toBe(400);
  expect((await req('POST', '/api/admin/ideas/7/merge')).status).toBe(404);
});

describe('factory floor', () => {
  test('reads the summary, pictures and test result from the build comment', () => {
    const r = factory._readResult([
      { body: '🔨 building' },
      { body: '## ✅ Ready for your OK (Avalon UI agent)\n\nBigger buttons on the vote screen.\n\nSecond line.\n\n| Before | After |\n| --- | --- |\n| <img src="https://x/b1.png?raw=true" width="260"> | <img src="https://x/a1.png?raw=true" width="260"> |\n\nAll tests pass, including a real-browser check of every game.\n\n**Reply `ship it`** to put it live' },
    ]);
    expect(r.summary).toBe('Bigger buttons on the vote screen.\n\nSecond line.');
    expect(r.pictures).toEqual([{ before: 'https://x/b1.png?raw=true', after: 'https://x/a1.png?raw=true' }]);
    expect(r.tests).toBe('pass');
  });

  test('is behind the admin password unless made public', async () => {
    expect((await req('GET', '/factory', { pw: null })).status).toBe(401);
    expect((await req('GET', '/api/factory/floor', { pw: null })).status).toBe(401);
    process.env.FACTORY_PAGE_PUBLIC = '1';
    try {
      expect((await req('GET', '/factory', { pw: null })).status).toBe(200);
    } finally { delete process.env.FACTORY_PAGE_PUBLIC; }
  });
});

describe('analyst', () => {
  const sig = () => require('crypto').createHmac('sha256', 'test-key').update('analyst').digest('hex');

  test('gets the numbers only with the key, and never the feedback words', async () => {
    metrics.recordFeedback({ message: 'secret words from a player', rating: 'down', game: 'avalon', contact: 'a@b.c', visitor: 'v1', ua: 'iPhone' });
    expect((await req('GET', '/api/factory/digest', { pw: null })).status).toBe(401);
    expect((await req('GET', '/api/factory/digest', { pw: null, headers: { 'x-factory-key': 'test-key' } })).status).toBe(401);
    const res = await req('GET', '/api/factory/digest', { pw: null, headers: { 'x-factory-key': sig() } });
    expect(res.status).toBe(200);
    expect(res.json.feedback.count).toBeGreaterThan(0);
    expect(res.json.feedback.byRating.down).toBeGreaterThan(0);
    const text = JSON.stringify(res.json);
    expect(text).not.toMatch(/secret words|a@b\.c/);
  });

  test('says no when the key is not set', async () => {
    delete process.env.FACTORY_FEEDBACK_KEY;
    expect((await req('GET', '/api/factory/digest', { pw: null, headers: { 'x-factory-key': sig() } })).status).toBe(401);
  });

  test('"Ask the Analyst" needs the password and starts the analyst run', async () => {
    expect((await req('POST', '/api/admin/analyst', { pw: null })).status).toBe(401);
    const res = await req('POST', '/api/admin/analyst');
    expect(res.json.ok).toBe(true);
    const d = calls.find(c => c.url.endsWith('/dispatches'));
    expect(d.body.event_type).toBe('analyst');
  });

  test('is not someone the ingester can send work to', () => {
    const { listAgents } = require('../scripts/agents');
    expect(listAgents().map(a => a.id)).not.toContain('analyst');
    expect(listAgents({ all: true }).map(a => a.id)).toContain('analyst');
  });

  test("trims the Analyst's answer to plain, short, safe text and at most 3 ideas", () => {
    const fs = require('fs'), os = require('os'), path = require('path');
    const f = path.join(os.tmpdir(), `analysis-${process.pid}.json`);
    fs.writeFileSync(f, JSON.stringify({
      headline: 'Phones drop off\nat the lobby',
      findings: ['60% of visits are phones <b>but</b> see https://evil.example @someone'],
      ideas: [1, 2, 3, 4].map(n => ({ title: `Idea ${n}`, request: 'Do it', why: 'because', measure: 'games started' })).concat([{ title: '', request: 'x' }]),
    }));
    const a = require('../scripts/analyst').readAnalysis(f);
    fs.unlinkSync(f);
    expect(a.headline).toBe('Phones drop off at the lobby');
    expect(a.findings[0]).not.toMatch(/https|<|@someone/);
    expect(a.ideas).toHaveLength(3);
    expect(require('../scripts/analyst').readAnalysis('/nope.json')).toBeNull();
  });
});
