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
//   FACTORY_REPO          owner/name, defaults to aneesh-123/Avalon
// Comments are posted as the token's owner, which is what lets the workflow
// trust them (it only acts on the repo owner's own words).
//
// Like metrics.js, this must never require server/db.js.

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
function enabled() { return !!process.env.FACTORY_GITHUB_TOKEN; }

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

async function dispatch(payload) {
  await gh('POST', '/dispatches', { event_type: 'feedback', client_payload: payload });
}

// The owner's idea box. Goes through the ingester like everything else, so
// it lands with the right agent; marked as the owner's so it always builds.
async function createIdea({ text, game }) {
  text = clean(text, 4000);
  if (text.length < 5) return { ok: false, error: 'Write a bit more about the idea.' };
  if (!enabled()) return { ok: false, error: 'The idea box is off. Add FACTORY_GITHUB_TOKEN in Render to turn it on.' };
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
  if (!enabled()) return { ok: false, enabled: false, entries: [] };
  const [log] = await gh('GET', '/issues?labels=ingester-log&state=all&per_page=1');
  if (!log) return { ok: true, enabled: true, entries: [] };
  const n = log.comments || 0;
  const page = Math.max(1, Math.ceil(n / 30));
  let comments = await gh('GET', `/issues/${log.number}/comments?per_page=30&page=${page}`);
  if (comments.length < 10 && page > 1) comments = (await gh('GET', `/issues/${log.number}/comments?per_page=30&page=${page - 1}`)).concat(comments);
  return {
    ok: true, enabled: true, url: log.html_url,
    entries: comments.slice(-12).reverse().map(c => ({ at: c.created_at, text: c.body })),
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
  return { ok: true };
}

module.exports = { createIdea, forwardFeedback, listIdeas, ingesterLog, answer, enabled, _statusOf: statusOf, _sent: sent };
