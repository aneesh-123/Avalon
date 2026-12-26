/**
 * agents.js — Reads the agent files in agents/ (one .md per agent, see
 * agents/README.md) for the ingester and build workflows.
 *
 *   node scripts/agents.js            → JSON list [{ id, name, route_when, fallback }]
 *   node scripts/agents.js --id=trivia → that agent as JSON, or the fallback
 *                                        agent if the id is unknown
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'agents');

function parse(file) {
  const text = fs.readFileSync(path.join(DIR, file), 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r/g, ''));
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  if (!meta.name) return null;
  return {
    id: file.replace(/\.md$/, ''),
    name: meta.name,
    route_when: meta.route_when || '',
    fallback: meta.fallback === 'true',
    builds: meta.builds !== 'false',
    file: `agents/${file}`,
  };
}

// Agents that build changes, which the ingester can route to. Pass
// { all: true } to include the others (the Analyst only suggests).
function listAgents({ all = false } = {}) {
  return fs.readdirSync(DIR)
    .filter(f => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .sort().map(parse).filter(Boolean).filter(a => all || a.builds);
}

function findAgent(id) {
  const all = listAgents();
  return all.find(a => a.id === id) || all.find(a => a.fallback) || all[0];
}

module.exports = { listAgents, findAgent };

if (require.main === module) {
  const id = (process.argv.find(a => a.startsWith('--id=')) || '').slice(5);
  console.log(JSON.stringify(process.argv.some(a => a.startsWith('--id=')) ? findAgent(id) : listAgents(), null, 2));
}
