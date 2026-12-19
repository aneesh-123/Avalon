// The "idea factory": the owner types a feature idea on /admin, and it becomes
// a GitHub issue labelled `factory`. A GitHub Actions workflow
// (.github/workflows/factory.yml) picks the issue up, has Claude build it on a
// branch, and posts before/after screenshots back on the issue. The owner then
// answers with "ship it", "change: …" or "discard" — from here or from GitHub.
//
// This file only talks to the GitHub REST API. It needs two settings:
//   FACTORY_GITHUB_TOKEN  a fine-grained token for the repo, Issues: read/write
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
};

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

function titleFor(text) {
  const first = text.split('\n')[0].replace(/\s+/g, ' ').trim();
  return first.length > 70 ? first.slice(0, 67).trimEnd() + '…' : first;
}

async function createIdea({ text, game }) {
  text = clean(text, 4000);
  if (text.length < 5) return { ok: false, error: 'Write a bit more about the idea.' };
  if (!enabled()) return { ok: false, error: 'The idea box is off. Add FACTORY_GITHUB_TOKEN in Render to turn it on.' };
  const where = GAMES[game] ? `**Game:** ${GAMES[game]}\n\n` : '';
  // The label is created on first use; GitHub refuses unknown labels on issues.
  await gh('POST', '/labels', { name: LABEL, color: 'c9a96e', description: 'Idea for Claude to build' }).catch(() => {});
  const issue = await gh('POST', '/issues', {
    title: `Idea: ${titleFor(text)}`,
    body: `${where}${text}\n\n---\n_Sent from the Game Night admin page. Claude will build this and post before and after pictures here._`,
    labels: [LABEL],
  });
  return { ok: true, number: issue.number, url: issue.html_url };
}

function statusOf(issue) {
  const names = (issue.labels || []).map(l => l.name);
  if (names.includes('factory:shipped')) return 'Live';
  if (issue.state === 'closed') return 'Discarded';
  for (const [label, text] of Object.entries(STATUS).reverse()) if (names.includes(label)) return text;
  return 'Queued';
}

async function listIdeas() {
  if (!enabled()) return { ok: false, enabled: false, ideas: [] };
  const issues = await gh('GET', `/issues?labels=${LABEL}&state=all&per_page=15&sort=created&direction=desc`);
  return {
    ok: true, enabled: true,
    ideas: issues.filter(i => !i.pull_request).map(i => ({
      number: i.number,
      title: i.title.replace(/^Idea:\s*/, ''),
      status: statusOf(i),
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

module.exports = { createIdea, listIdeas, answer, enabled, _statusOf: statusOf, _titleFor: titleFor };
