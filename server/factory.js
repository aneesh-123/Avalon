// The software factory's door. Raw feedback (a player's feedback sheet, or the
// owner's idea box on /admin) is sent to GitHub as a `feedback` event. The
// ingester (.github/workflows/ingest.yml) reads it, decides which agent in
// agents/ should handle it, and opens an issue for that agent, which builds it
// and posts before/after screenshots (.github/workflows/agent-build.yml). The
// owner then answers "ship it", "change: …", "build it" or "discard", from
// /admin or from GitHub.
//
// This file only talks to the GitHub REST API. It needs two settings:
//   FACTORY_GITHUB_TOKEN  a fine-grained token for the repo with
//                         Issues: read/write and Contents: read/write (the
//                         second is what GitHub requires to send an event)
//   FACTORY_FEEDBACK_KEY  any long passphrase, also saved as a GitHub secret of
//                         the same name. Feedback words are sealed with it, so
//                         players' raw words never show up on GitHub (the repo
//                         is public): only the ingester can open them, and it
//                         only ever posts its own clean summary.
//   FACTORY_REPO          owner/name, defaults to aneesh-123/Avalon
// Comments are posted as the token's owner, which is what lets the workflow
// trust them (it only acts on the repo owner's own words).
//
// Like metrics.js, this must never require server/db.js.

const crypto = require('crypto');

const LABEL = 'factory';
const API = process.env.FACTORY_GITHUB_API || 'https://api.github.com';   // overridable for demos

// Status labels the workflow puts on an issue, in the order they happen.
const STATUS = {
  'factory:building': 'Building',
  'factory:ready':    'Ready for your OK',
  'factory:shipping': 'Testing and shipping',
  'factory:shipped':  'Live',
  'factory:stuck':    'Stuck',
  'factory:question': 'Needs you',
  'factory:waiting':  'Waiting for you',
};

// Players can trigger the ingester, so cap how often per day (it also runs on
// GitHub's free robots, but nobody should be able to flood it). Owner ideas
// are never capped.
const PLAYER_EVENTS_PER_DAY = () => parseInt(process.env.FACTORY_PLAYER_EVENTS_PER_DAY || '40', 10);
const sent = { day: '', count: 0 };

function repo() { return process.env.FACTORY_REPO || 'aneesh-123/Avalon'; }
function enabled() { return !!(process.env.FACTORY_GITHUB_TOKEN && process.env.FACTORY_FEEDBACK_KEY); }

// AES-256-GCM, key = sha256(passphrase). Opened by scripts/open-feedback.js.
function seal(obj) {
  const key = crypto.createHash('sha256').update(process.env.FACTORY_FEEDBACK_KEY).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

// The raw words of recent feedback, kept here (never on GitHub) so /admin can
// show them next to what the ingester decided. Lost on restart; the full
// feedback list on /admin keeps them for good.
const RECENT_CAP = 300;
const recent = new Map();
function remember(entry) {
  recent.set(entry.id, entry);
  while (recent.size > RECENT_CAP) recent.delete(recent.keys().next().value);
}

async function gh(method, path, body) {
  const res = await fetch(`${API}/repos/${repo()}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.FACTORY_GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'game-night-idea-factory',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `GitHub said ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const GAMES = { avalon: 'Avalon', imposter: 'Imposter', trivia: 'Trivia Night', council: 'The Council', site: 'The website' };

function clean(text, max) {
  return String(text ?? '').replace(/\r/g, '').trim().slice(0, max);
}

async function dispatch({ message, ...meta }) {
  const id = crypto.randomBytes(5).toString('hex');
  remember({ id, message, at: new Date().toISOString(), ...meta });
  await gh('POST', '/dispatches', { event_type: 'feedback', client_payload: { id, ...meta, sealed: seal({ message }) } });
}

// The owner's idea box. Goes through the ingester like everything else, so
// it lands with the right agent; marked as the owner's so it always builds.
async function createIdea({ text, game }) {
  text = clean(text, 4000);
  if (text.length < 5) return { ok: false, error: 'Write a bit more about the idea.' };
  if (!enabled()) return { ok: false, error: 'The idea box is off. Add FACTORY_GITHUB_TOKEN and FACTORY_FEEDBACK_KEY in Render to turn it on.' };
  await dispatch({ from: 'owner', message: text, game: GAMES[game] ? game : null });
  return { ok: true };
}

// A player's feedback, forwarded raw. Never the contact field: that stays in
// the owner's admin page only. Returns quietly when off or over the cap.
async function forwardFeedback({ message, rating, game, device }) {
  if (!enabled() || process.env.FACTORY_PLAYER_FEEDBACK === 'off') return { ok: false, skipped: 'off' };
  const day = new Date().toISOString().slice(0, 10);
  if (sent.day !== day) { sent.day = day; sent.count = 0; }
  if (sent.count >= PLAYER_EVENTS_PER_DAY()) return { ok: false, skipped: 'daily cap' };
  sent.count++;
  await dispatch({
    from: 'player',
    message: clean(message, 2000),
    game: GAMES[game] ? game : null,
    rating: ['up', 'down'].includes(rating) ? rating : null,
    device: device || null,
  });
  return { ok: true };
}

function statusOf(issue) {
  const names = (issue.labels || []).map(l => l.name);
  if (names.includes('factory:shipped')) return 'Live';
  if (issue.state === 'closed') return 'Discarded';
  for (const [label, text] of Object.entries(STATUS).reverse()) if (names.includes(label)) return text;
  return 'Queued';
}

// "agent:avalon-ui" -> "Avalon UI agent", using the name the ingester wrote
// into the issue title ("[Avalon UI agent] …") when there is one.
function agentOf(issue) {
  const m = /^\[([^\]]+)\]/.exec(issue.title || '');
  if (m) return m[1];
  const l = (issue.labels || []).find(x => x.name.startsWith('agent:'));
  return l ? l.name.slice(6) : null;
}

// The ingester's own notes: one comment per piece of feedback it read, on
// the issue labelled `ingester-log`.
async function ingesterLog() {
  if (!process.env.FACTORY_GITHUB_TOKEN) return { ok: false, enabled: false, entries: [] };
  const [log] = await gh('GET', '/issues?labels=ingester-log&state=all&per_page=1');
  if (!log) return { ok: true, enabled: true, entries: [] };
  const n = log.comments || 0;
  const page = Math.max(1, Math.ceil(n / 30));
  let comments = await gh('GET', `/issues/${log.number}/comments?per_page=30&page=${page}`);
  if (comments.length < 10 && page > 1) comments = (await gh('GET', `/issues/${log.number}/comments?per_page=30&page=${page - 1}`)).concat(comments);
  return {
    ok: true, enabled: true, url: log.html_url,
    entries: comments.slice(-12).reverse().map(c => {
      const fid = /<!-- fid:([0-9a-f]+) -->/.exec(c.body || '');
      const said = fid && recent.get(fid[1]);
      return { at: c.created_at, text: (c.body || '').replace(/<!--[\s\S]*?-->/g, '').trim(), said: said ? said.message : null };
    }),
  };
}

async function listIdeas() {
  if (!enabled()) return { ok: false, enabled: false, ideas: [] };
  const issues = await gh('GET', `/issues?labels=${LABEL}&state=all&per_page=15&sort=created&direction=desc`);
  return {
    ok: true, enabled: true,
    ideas: issues.filter(i => !i.pull_request).map(i => ({
      number: i.number,
      title: i.title.replace(/^(Idea|Feedback):\s*/, '').replace(/^\[[^\]]+\]\s*/, ''),
      status: statusOf(i),
      agent: agentOf(i),
      fromPlayer: (i.labels || []).some(l => l.name === 'from-player'),
      url: i.html_url,
      at: i.created_at,
    })),
  };
}

// The workflow reads these exact words. Anything else is just a comment.
async function answer(number, kind, text) {
  number = parseInt(number, 10);
  if (!Number.isInteger(number) || number < 1) return { ok: false, error: 'Unknown idea.' };
  if (!enabled()) return { ok: false, error: 'The idea box is off.' };
  let body;
  if (kind === 'ship') body = 'ship it';
  else if (kind === 'build') body = 'build it';
  else if (kind === 'discard') body = 'discard';
  else if (kind === 'change') {
    text = clean(text, 4000);
    if (text.length < 3) return { ok: false, error: 'Say what to change.' };
    body = `change: ${text}`;
  } else return { ok: false, error: 'Unknown answer.' };
  // Only answer ideas, never an unrelated issue someone guessed the number of.
  const issue = await gh('GET', `/issues/${number}`);
  if (!(issue.labels || []).some(l => l.name === LABEL)) return { ok: false, error: 'That is not an idea.' };
  await gh('POST', `/issues/${number}/comments`, { body });
  floorCache = { at: 0, data: null }; // the next look at the factory shows this answer
  return { ok: true };
}


// ── The factory floor (/factory) ──
// Everything the dashboard shows, from GitHub: each request, which agent has
// it, where it is, its before/after pictures and summary, and the ingester's
// decisions. Never players' raw words (those stay on /admin). Cached a minute
// so a busy page can't run through GitHub's rate limit.
const STAGE = {
  Queued: 'building', Building: 'building', 'Waiting for you': 'waiting',
  'Ready for your OK': 'review', 'Testing and shipping': 'shipping', Live: 'live',
  Stuck: 'stuck', 'Needs you': 'stuck', Discarded: 'dropped',
};

// Pull the summary and picture pairs out of the builder's latest result comment.
function readResult(comments) {
  const c = [...comments].reverse().find(x => /^## (✅|⚠️|❓|🛑)/u.test(x.body || ''));
  if (!c) return { resultAt: null, summary: null, pictures: [], tests: null };
  const body = c.body.replace(/\r/g, '');
  const after = body.split('\n').slice(1).join('\n');
  const summary = after.split(/\n\| Before|\nAll tests|\nSome tests|\n\*\*Reply|\nReply \*\*/)[0].trim();
  const pictures = [];
  const row = /<img src="([^"]+)"[^>]*>\s*\|\s*<img src="([^"]+)"/g;
  let m;
  while ((m = row.exec(body))) pictures.push({ before: m[1], after: m[2] });
  return {
    resultAt: c.created_at || null,
    summary: summary.slice(0, 900) || null,
    pictures,
    tests: /All tests pass/.test(body) ? 'pass' : /Some tests fail/.test(body) ? 'fail' : null,
  };
}

let floorCache = { at: 0, data: null };
function firstSentence(body) {
  const para = String(body || '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  const m = /^(.{20,}?[.!?])(\s|$)/.exec(para);
  const s = m ? m[1] : para;
  return s.length > 140 ? s.slice(0, 137).replace(/\s+\S*$/, '') + '…' : s;
}

async function floor() {
  if (!process.env.FACTORY_GITHUB_TOKEN) return { ok: false, error: 'Add FACTORY_GITHUB_TOKEN in Render to see the factory.' };
  if (floorCache.data && Date.now() - floorCache.at < 60_000) return floorCache.data;
  const { listAgents } = require('../scripts/agents');
  const agents = listAgents().map(a => ({ id: a.id, name: a.name, does: a.route_when, fallback: a.fallback }));
  const issues = (await gh('GET', `/issues?labels=${LABEL}&state=all&per_page=30&sort=created&direction=desc`))
    .filter(i => !i.pull_request);
  const requests = await Promise.all(issues.map(async i => {
    const comments = i.comments ? await gh('GET', `/issues/${i.number}/comments?per_page=50`).catch(() => []) : [];
    const agentLabel = (i.labels || []).find(l => l.name.startsWith('agent:'));
    const status = statusOf(i);
    return {
      number: i.number,
      title: i.title.replace(/^(Idea|Feedback):\s*/, '').replace(/^\[[^\]]+\]\s*/, ''),
      // Requests made before agents were merged keep their old label; show them under today's agent.
      ...(() => {
        const id = agentLabel ? agentLabel.name.slice(6) : null;
        const known = agents.find(a => a.id === id) || agents.find(a => a.fallback) || agents[0];
        return known ? { agent: known.name, agentId: known.id } : { agent: agentOf(i), agentId: id };
      })(),
      status, stage: STAGE[status] || 'building',
      from: (i.labels || []).some(l => l.name === 'from-player') ? 'player'
        : (i.labels || []).some(l => l.name === 'from-analyst') ? 'analyst' : 'owner',
      at: i.created_at, updated: i.updated_at, closedAt: i.closed_at, url: i.html_url,
      // One line on what the change is for: the ingester's rewritten request (never a player's words).
      ask: firstSentence(i.body),
      ...readResult(comments),
    };
  }));
  const log = await ingesterLog().catch(() => ({ entries: [] }));
  // The Tester's reports: one comment per run on the issue labelled tester-log.
  let tester = [];
  try {
    const [tl] = await gh('GET', '/issues?labels=tester-log&state=all&per_page=1');
    if (tl && tl.comments) {
      const page = Math.max(1, Math.ceil(tl.comments / 30));
      tester = (await gh('GET', `/issues/${tl.number}/comments?per_page=30&page=${page}`))
        .slice(-6).reverse().map(c => ({ at: c.created_at, text: (c.body || '').replace(/<!--[\s\S]*?-->/g, '').trim() }));
    }
  } catch { /* no reports yet */ }
  // The Analyst's latest report: its headline (first bold line) and when.
  let analyst = null;
  try {
    const [al] = await gh('GET', '/issues?labels=analyst-log&state=all&per_page=1');
    if (al && al.comments) {
      const last = (await gh('GET', `/issues/${al.number}/comments?per_page=100&page=${Math.ceil(al.comments / 100)}`)).pop();
      const m = /\*\*(.+?)\*\*/.exec(last.body || '');
      analyst = { at: last.created_at, headline: m ? m[1] : '', url: last.html_url };
    }
  } catch { /* no reports yet */ }
  const [logIssue] = await gh('GET', '/issues?labels=ingester-log&state=all&per_page=1').catch(() => []);
  const count = st => requests.filter(r => r.stage === st).length;
  const data = {
    ok: true,
    agents,
    requests,
    decisions: (log.entries || []).map(e => ({ at: e.at, text: e.text })),   // no raw words
    tester,
    analyst,
    counts: {
      feedback: logIssue ? logIssue.comments : 0,
      routed: requests.length,
      building: count('building'),
      review: count('review') + count('waiting') + count('shipping'),
      live: count('live'),
    },
  };
  floorCache = { at: Date.now(), data };
  return data;
}

// ── The Analyst (analyst.yml) ──
// The workflow sends HMAC(FACTORY_FEEDBACK_KEY, 'analyst') so the key itself
// never travels; anything else gets nothing.
function analystKey() {
  const key = process.env.FACTORY_FEEDBACK_KEY;
  return key ? require('crypto').createHmac('sha256', key).update('analyst').digest('hex') : null;
}
function analystKeyOk(given) {
  const want = analystKey();
  if (!want || typeof given !== 'string' || given.length !== want.length) return false;
  return require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(want));
}
async function askAnalyst() {
  if (!enabled()) return { ok: false, error: 'The factory is not connected yet.' };
  await gh('POST', '/dispatches', { event_type: 'analyst', client_payload: { by: 'owner' } });
  return { ok: true };
}

module.exports = { analystKey, analystKeyOk, askAnalyst, floor, _readResult: readResult, _floorCache: () => floorCache, _recent: recent, createIdea, forwardFeedback, listIdeas, ingesterLog, answer, enabled, _statusOf: statusOf, _sent: sent };
