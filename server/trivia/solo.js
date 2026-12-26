// One-phone Trivia: a single shared phone is passed round the table. Each
// question goes to the next player (or team) in turn, who answers it by
// picking A, B, C or D.
//
// Like Imposter's pass-and-play, no room is stored: the whole deal goes back
// to the one phone that asked, because that phone IS the game. There is
// nothing to coordinate between devices and nothing to reconnect to. The deal
// carries the answer key, which is safe here — everyone at the table watches
// the same screen and the answer is shown to them straight after.
const { questionsIn, categoryList, categoryName, categoryIcon, isCategory } = require('./questions');
const { shuffle } = require('./rooms');
const { TEAM_STYLES, POINTS } = require('./engine');

const SOLO_MIN_PLAYERS = 1;
const SOLO_MAX_PLAYERS = 8;
const SOLO_EACH_CHOICES = [3, 5, 10];   // questions per player
const SOLO_NAME_MAX = 20;

function cleanNames(names) {
  return (Array.isArray(names) ? names : [])
    .map(n => (typeof n === 'string' ? n : '').replace(/\s+/g, ' ').trim().slice(0, SOLO_NAME_MAX))
    .filter(Boolean)
    .filter((n, i, arr) => arr.findIndex(x => x.toLowerCase() === n.toLowerCase()) === i);
}

// Returns { error } or { players, questions, each, points }.
// Question i is for players[i % players.length], so everyone gets the same
// number of questions and the turn order never changes.
function soloDeal(names, config) {
  const clean = cleanNames(names);
  if (clean.length < SOLO_MIN_PLAYERS) return { error: 'Add at least one player.' };
  if (clean.length > SOLO_MAX_PLAYERS) return { error: `At most ${SOLO_MAX_PLAYERS} players.` };

  const c = config && typeof config === 'object' ? config : {};
  const each = SOLO_EACH_CHOICES.includes(parseInt(c.each, 10)) ? parseInt(c.each, 10) : 5;
  const cats = (Array.isArray(c.categories) ? c.categories : [])
    .filter(id => typeof id === 'string' && isCategory(id))
    .filter((id, i, arr) => arr.indexOf(id) === i);
  const picked = cats.length ? cats : categoryList().map(x => x.id);

  const need = clean.length * each;
  const used = new Set();
  const out = [];
  const take = pool => {
    for (const q of shuffle(pool)) {
      if (out.length >= need) return;
      if (used.has(q.id)) continue;
      used.add(q.id);
      out.push(q);
    }
  };
  take(picked.flatMap(id => questionsIn(id)));
  // A small pick can run dry with many players: top up from everything.
  if (out.length < need) take(categoryList().flatMap(x => questionsIn(x.id)));

  const questions = out.map(q => {
    const choices = shuffle([q.a, ...q.wrong]);
    return {
      text: q.q,
      choices,
      correctIndex: choices.indexOf(q.a),
      answer: q.a,
      category: { id: q.category, name: categoryName(q.category), icon: categoryIcon(q.category) },
    };
  });

  const players = clean.map((name, i) => ({
    name, crest: TEAM_STYLES[i % TEAM_STYLES.length].crest, color: TEAM_STYLES[i % TEAM_STYLES.length].color,
  }));
  return { players, questions, each, points: POINTS };
}

module.exports = { soloDeal, SOLO_MIN_PLAYERS, SOLO_MAX_PLAYERS, SOLO_EACH_CHOICES };
