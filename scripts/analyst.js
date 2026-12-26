/**
 * analyst.js — The plain-script half of the Analyst (analyst.yml).
 *
 *   node scripts/analyst.js gather  → .factory/history.json, the factory's own
 *                                     record (requests, Ingester and Tester notes)
 *   node scripts/analyst.js file    → reads .factory/analysis.json (the Analyst's
 *                                     answer), files its ideas as requests that
 *                                     wait for the owner, and posts the report
 *
 * Needs GH_TOKEN and GITHUB_REPOSITORY. Everything it reads from GitHub is
 * already public and neutral (the Ingester never posts players' words), and
 * everything it writes is the Analyst's own words, checked and trimmed here.
 */
const fs = require('fs');

const REPO = process.env.GITHUB_REPOSITORY || 'aneesh-123/Avalon';
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const MAX_IDEAS = 3;

async function gh(method, path, body) {
  const res = await fetch(`${API}/repos/${REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json();
}

const STATUS = [
  ['factory:shipped', 'live'], ['factory:shipping', 'shipping'], ['factory:ready', 'waiting for owner OK'],
  ['factory:stuck', 'stuck'], ['factory:question', 'agent has a question'], ['factory:waiting', 'waiting for owner to start'],
  ['factory:building', 'building'],
];
function statusOf(issue) {
  const names = issue.labels.map(l => l.name);
  if (names.includes('factory:shipped')) return 'live';
  if (issue.state === 'closed') return 'rejected by owner';
  for (const [label, text] of STATUS) if (names.includes(label)) return text;
  return 'queued';
}
const fromOf = issue => {
  const n = issue.labels.map(l => l.name);
  return n.includes('from-player') ? 'player' : n.includes('from-analyst') ? 'analyst' : 'owner';
};
// Log comments carry a run link and a hidden id; the Analyst needs neither.
const tidy = t => String(t || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\s*·\s*\[run\]\([^)]*\)/g, '').trim().slice(0, 600);

async function lastComments(label, n) {
  const [log] = await gh('GET', `/issues?labels=${label}&state=all&per_page=1`);
  if (!log) return [];
  const total = log.comments, page = Math.max(1, Math.ceil(total / 100));
  const list = await gh('GET', `/issues/${log.number}/comments?per_page=100&page=${page}`);
  return list.slice(-n).map(c => ({ at: c.created_at, note: tidy(c.body) }));
}

async function gather() {
  const issues = (await gh('GET', '/issues?labels=factory&state=all&per_page=100&sort=created&direction=desc'))
    .filter(i => !i.pull_request);
  const history = {
    requests: issues.map(i => ({
      number: i.number, title: i.title.replace(/^\[[^\]]+\]\s*/, ''), status: statusOf(i),
      from: fromOf(i), opened: i.created_at.slice(0, 10),
    })),
    ingester: await lastComments('ingester-log', 40),
    tester: await lastComments('tester-log', 8),
  };
  fs.mkdirSync('.factory', { recursive: true });
  fs.writeFileSync('.factory/history.json', JSON.stringify(history, null, 2));
  console.log(`history: ${history.requests.length} requests, ${history.ingester.length} ingester notes, ${history.tester.length} tester results`);
}

// One line of plain text: no markdown tricks, no mentions, no links.
const plain = (s, max) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/[<>`]/g, '').replace(/@(\w)/g, '$1')
  .replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

function readAnalysis(path = '.factory/analysis.json') {
  let a;
  try { a = JSON.parse(fs.readFileSync(path, 'utf8')); } catch { return null; }
  const findings = (Array.isArray(a.findings) ? a.findings : []).map(f => plain(f, 220)).filter(Boolean).slice(0, 4);
  const ideas = (Array.isArray(a.ideas) ? a.ideas : []).map(i => ({
    title: plain(i.title, 60), request: plain(i.request, 600), why: plain(i.why, 240), measure: plain(i.measure, 160),
  })).filter(i => i.title && i.request).slice(0, MAX_IDEAS);
  return { headline: plain(a.headline, 120) || 'This week at Game Night', findings, ideas };
}

const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

async function file() {
  const a = readAnalysis();
  if (!a) { console.log('The Analyst gave no answer.'); return; }
  for (const [name, color] of [['factory', 'c9a96e'], ['agent:builder', 'c9a96e'], ['from-analyst', '6b8afd'], ['factory:waiting', 'c9a96e'], ['analyst-log', '5a4a2a']]) {
    await gh('POST', '/labels', { name, color }).catch(() => {});
  }
  // Skip anything already asked for, waiting, being built, or rejected.
  const seen = (await gh('GET', '/issues?labels=factory&state=all&per_page=100')).map(i => norm(i.title.replace(/^\[[^\]]+\]\s*/, '')));
  const made = [];
  for (const idea of a.ideas) {
    if (seen.includes(norm(idea.title))) { made.push({ ...idea, skipped: true }); continue; }
    const body = `${idea.request}\n\n**Why:** ${idea.why}\n\n**How we'll know it worked:** ${idea.measure}\n\n**From:** the Analyst, from this week's numbers. Nothing is built until you tap Build it.`;
    const issue = await gh('POST', '/issues', {
      title: `[Builder] ${idea.title}`, body,
      labels: ['factory', 'agent:builder', 'from-analyst', 'factory:waiting'],
    });
    made.push({ ...idea, number: issue.number });
  }
  let [log] = await gh('GET', '/issues?labels=analyst-log&state=all&per_page=1');
  if (!log) log = await gh('POST', '/issues', { title: 'Analyst reports', labels: ['analyst-log'],
    body: 'What the Analyst found each time it looked at the numbers, and what it suggested. Newest at the bottom.' });
  const run = process.env.RUN_URL ? ` · [run](${process.env.RUN_URL})` : '';
  const report = [
    `**${a.headline}**`, '',
    ...a.findings.map(f => `- ${f}`), '',
    made.length ? '**Ideas for you:**' : '_No ideas this time._',
    ...made.map(m => m.skipped ? `- ${m.title} (already asked for)` : `- #${m.number} ${m.title}: ${m.why}`),
    '', `_${new Date().toISOString().slice(0, 10)}${run}_`,
  ].join('\n');
  await gh('POST', `/issues/${log.number}/comments`, { body: report });
  console.log(report);
}

module.exports = { readAnalysis, statusOf, tidy, plain };

if (require.main === module) {
  const cmd = process.argv[2];
  (cmd === 'gather' ? gather() : cmd === 'file' ? file() : Promise.reject(new Error('use: gather | file')))
    .catch(e => { console.error(e.message); process.exit(1); });
}
