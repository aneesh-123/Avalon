// The idea factory's admin routes: password-only, and they turn the owner's
// words into GitHub issues and the exact replies the workflow listens for.

const http    = require('http');
const express = require('express');
const { registerSiteRoutes } = require('../server/site');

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
  delete process.env.FACTORY_REPO;
  calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : undefined, auth: opts.headers?.authorization });
    const ok = data => ({ ok: true, status: 200, json: async () => data });
    if (url.endsWith('/labels')) return { ok: false, status: 422, json: async () => ({ message: 'exists' }) };
    if (url.endsWith('/issues') && opts.method === 'POST') return ok({ number: 42, html_url: 'https://github.com/x/y/issues/42' });
    if (/\/issues\?labels=factory/.test(url)) return ok([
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

function req(method, path, { body, pw = 'pw' } = {}) {
  return new Promise((resolve, reject) => {
    const headers = pw ? { authorization: 'Basic ' + Buffer.from('a:' + pw).toString('base64') } : {};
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

test('an idea becomes a labelled GitHub issue', async () => {
  const res = await req('POST', '/api/admin/ideas', { body: { text: 'Make the vote buttons bigger on phones\nThey are hard to tap', game: 'avalon' } });
  expect(res.status).toBe(200);
  expect(res.json).toMatchObject({ ok: true, number: 42 });
  const issue = calls.find(c => c.url.endsWith('/repos/aneesh-123/Avalon/issues'));
  expect(issue.auth).toBe('Bearer tok');
  expect(issue.body.labels).toEqual(['factory']);
  expect(issue.body.title).toBe('Idea: Make the vote buttons bigger on phones');
  expect(issue.body.body).toContain('**Game:** Avalon');
  expect(issue.body.body).toContain('They are hard to tap');
});

test('refuses an empty idea, and says so when the token is missing', async () => {
  expect((await req('POST', '/api/admin/ideas', { body: { text: ' ' } })).status).toBe(400);
  delete process.env.FACTORY_GITHUB_TOKEN;
  const res = await req('POST', '/api/admin/ideas', { body: { text: 'Bigger buttons' } });
  expect(res.status).toBe(400);
  expect(res.json.error).toMatch(/FACTORY_GITHUB_TOKEN/);
  expect((await req('GET', '/api/admin/ideas')).json).toMatchObject({ enabled: false });
  expect(calls).toHaveLength(0);
});

test('lists ideas with a plain status', async () => {
  const res = await req('GET', '/api/admin/ideas');
  expect(res.json.ideas.map(i => [i.number, i.title, i.status])).toEqual([
    [3, 'Bigger buttons', 'Ready for your OK'],
    [2, 'Dark mode', 'Live'],
    [1, 'Nope', 'Discarded'],
  ]);
});

test('ship, change and discard post the exact words the workflow listens for', async () => {
  expect((await req('POST', '/api/admin/ideas/7/ship')).status).toBe(200);
  expect((await req('POST', '/api/admin/ideas/7/change', { body: { text: 'make it blue' } })).status).toBe(200);
  expect((await req('POST', '/api/admin/ideas/7/discard')).status).toBe(200);
  const said = calls.filter(c => c.url.endsWith('/issues/7/comments')).map(c => c.body.body);
  expect(said).toEqual(['ship it', 'change: make it blue', 'discard']);
});

test('will not comment on an issue that is not an idea', async () => {
  const res = await req('POST', '/api/admin/ideas/8/ship');
  expect(res.status).toBe(400);
  expect(calls.some(c => c.url.endsWith('/comments'))).toBe(false);
  expect((await req('POST', '/api/admin/ideas/abc/ship')).status).toBe(400);
  expect((await req('POST', '/api/admin/ideas/7/merge')).status).toBe(404);
});
