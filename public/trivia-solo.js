// trivia-solo.js — Trivia Night on one shared phone ("One Phone").
//
// Same idea as Imposter's pass-and-play: type the names, pass the phone. The
// server deals the questions ('triv:solo-deal'); this file just walks the
// table through them. Question i belongs to player i % players.length, so
// everyone gets the same number of turns. No room, nothing to rejoin.
// Uses the page's socket, showScreen, esc and appStorage from client.js.
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const LETTERS = ['A', 'B', 'C', 'D'];
  const NAMES_KEY = 'trivia-solo-names';
  const MAX_PLAYERS = 8;

  let names = [];
  try { names = JSON.parse(appStorage.getItem(NAMES_KEY)) || []; } catch { names = []; }
  if (!Array.isArray(names)) names = [];
  const saveNames = () => { try { appStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch {} };

  let categories = [];
  const pickedCats = new Set();
  let catsReady = false;
  let each = 5;

  // The game in progress.
  let game = null;   // { players, questions, scores, i, stage: 'pass'|'question'|'reveal'|'end', chosen }

  // ── Setup ──────────────────────────────────────────────────────────────
  $('triv-btn-solo')?.addEventListener('click', () => {
    $('triv-solo-error').textContent = '';
    setCatsOpen(false);
    socket.emit('triv:get-categories');
    renderSetup();
    showScreen('triv-solo-setup');
  });

  socket.on('triv:categories', ({ categories: list }) => {
    categories = Array.isArray(list) ? list : [];
    if (!catsReady && categories.length) {
      categories.forEach(c => pickedCats.add(c.id));   // all of them: the quickest start
      catsReady = true;
    }
    renderSetup();
  });

  function addName() {
    const input = $('triv-solo-name');
    const name = input.value.replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!name) return;
    if (names.length >= MAX_PLAYERS) { $('triv-solo-error').textContent = `At most ${MAX_PLAYERS} players.`; return; }
    if (!names.some(n => n.toLowerCase() === name.toLowerCase())) names.push(name);
    input.value = '';
    $('triv-solo-error').textContent = '';
    saveNames();
    renderSetup();
    input.focus();
  }
  $('triv-solo-add').addEventListener('click', addName);
  $('triv-solo-name').addEventListener('keydown', e => { if (e.key === 'Enter') addName(); });

  $('triv-solo-names').addEventListener('click', e => {
    const x = e.target.closest('[data-remove]');
    if (!x) return;
    names.splice(+x.dataset.remove, 1);
    saveNames();
    renderSetup();
  });

  $('triv-solo-each').addEventListener('click', e => {
    const b = e.target.closest('[data-each]');
    if (b) { each = +b.dataset.each; renderSetup(); }
  });

  $('triv-solo-cats').addEventListener('click', e => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    const id = chip.dataset.cat;
    if (pickedCats.has(id)) pickedCats.delete(id); else pickedCats.add(id);
    renderSetup();
  });
  $('triv-solo-cat-all').addEventListener('click', () => {
    if (pickedCats.size === categories.length) pickedCats.clear();
    else categories.forEach(c => pickedCats.add(c.id));
    renderSetup();
  });

  // Every category is on by default, so the list is folded away: a first
  // game is names, then Start.
  function setCatsOpen(open) {
    $('triv-solo-cat-panel').hidden = !open;
    $('triv-solo-cat-toggle').setAttribute('aria-expanded', String(open));
    $('triv-solo-cat-toggle').classList.toggle('open', open);
  }
  $('triv-solo-cat-toggle').addEventListener('click', () => setCatsOpen($('triv-solo-cat-panel').hidden));

  function renderSetup() {
    $('triv-solo-names').innerHTML = names.map((n, i) => `
      <span class="triv-solo-chip">${esc(n)}<button class="triv-solo-x" data-remove="${i}" aria-label="Remove ${esc(n)}">✕</button></span>`).join('')
      || '<p class="triv-muted">Add everyone who’s playing.</p>';
    document.querySelectorAll('#triv-solo-each [data-each]').forEach(b => b.classList.toggle('selected', +b.dataset.each === each));
    $('triv-solo-cats').innerHTML = categories.map(c => `
      <button class="triv-cat${pickedCats.has(c.id) ? ' selected' : ''}" data-cat="${esc(c.id)}">
        <span class="triv-cat-icon">${esc(c.icon)}</span>
        <span class="triv-cat-name">${esc(c.name)}</span>
      </button>`).join('') || '<p class="triv-muted">Loading categories…</p>';
    $('triv-solo-cat-sum').textContent = !categories.length || pickedCats.size === categories.length ? 'all'
      : pickedCats.size === 0 ? 'none' : `${pickedCats.size} picked`;
    $('triv-solo-cat-all').textContent = categories.length && pickedCats.size === categories.length ? 'Clear all' : 'Select all';
    $('triv-solo-start').disabled = !names.length || !pickedCats.size;
  }

  $('triv-solo-start').addEventListener('click', () => {
    // A name typed but not yet added still counts.
    if ($('triv-solo-name').value.trim()) addName();
    if (!names.length) { $('triv-solo-error').textContent = 'Add at least one player.'; return; }
    if (!pickedCats.size) { $('triv-solo-error').textContent = 'Pick at least one category.'; return; }
    $('triv-solo-start').disabled = true;
    socket.emit('triv:solo-deal', { names, config: { each, categories: [...pickedCats] } });
  });

  socket.on('triv:solo-error', msg => {
    $('triv-solo-error').textContent = msg;
    renderSetup();
    if ($('screen-triv-solo').classList.contains('active')) showScreen('triv-solo-setup');
  });

  socket.on('triv:solo-dealt', deal => {
    if (!deal || !Array.isArray(deal.players) || !Array.isArray(deal.questions) || !deal.questions.length) return;
    game = {
      players: deal.players, questions: deal.questions, points: deal.points || 100,
      scores: deal.players.map(() => 0), i: 0, stage: 'pass', chosen: null,
    };
    if (game.players.length === 1) game.stage = 'question';   // nobody to pass to
    renderSetup();
    render();
    showScreen('triv-solo');
  });

  // ── Play ───────────────────────────────────────────────────────────────
  const turnOf = i => game.players[i % game.players.length];

  function render() {
    if (!game) return;
    const q = game.questions[game.i];
    const p = turnOf(game.i);
    const total = game.questions.length;

    $('triv-solo-bar').innerHTML = game.stage === 'end'
      ? '<span class="triv-bar-round">Final scores</span>'
      : `<span class="triv-bar-round">Question ${game.i + 1} of ${total}</span><span class="triv-bar-cat">${esc(q.category.icon)} ${esc(q.category.name)}</span>`;

    $('triv-solo-scores').innerHTML = game.stage === 'end' ? '' : game.players.map((pl, k) => `
      <span class="triv-solo-score${pl === p ? ' turn' : ''}" style="border-color:${esc(pl.color)}">
        <span>${esc(pl.crest)} ${esc(pl.name)}</span><strong>${game.scores[k]}</strong></span>`).join('');

    const c = $('triv-solo-content');
    if (game.stage === 'pass') {
      c.innerHTML = `<div class="triv-solo-pass">
          <div class="triv-solo-pass-label">Pass the phone to</div>
          <div class="triv-solo-pass-crest">${esc(p.crest)}</div>
          <div class="triv-solo-pass-name" style="color:${esc(p.color)}">${esc(p.name)}</div>
        </div>
        <button class="primary-btn triv-solo-big" id="triv-solo-ready">I’m ready</button>`;
    } else if (game.stage === 'question') {
      c.innerHTML = `<p class="triv-solo-who" style="color:${esc(p.color)}">${esc(p.crest)} ${esc(p.name)}’s turn</p>
        <div class="triv-qcard"><div class="triv-qtext">${esc(q.text)}</div></div>
        <div class="triv-choices">${q.choices.map((ch, k) => `
          <button class="triv-choice" data-solo-choice="${k}">
            <span class="triv-choice-letter">${LETTERS[k]}</span><span class="triv-choice-text">${esc(ch)}</span></button>`).join('')}
        </div>`;
    } else if (game.stage === 'reveal') {
      const right = game.chosen === q.correctIndex;
      const last = game.i + 1 >= total;
      c.innerHTML = `<div class="triv-qcard"><div class="triv-qtext small">${esc(q.text)}</div></div>
        <div class="triv-choices">${q.choices.map((ch, k) => `
          <div class="triv-choice revealed${k === q.correctIndex ? ' right' : ''}${k === game.chosen && !right ? ' wrong' : ''}">
            <span class="triv-choice-letter">${k === q.correctIndex ? '✓' : LETTERS[k]}</span><span class="triv-choice-text">${esc(ch)}</span></div>`).join('')}
        </div>
        ${right
          ? `<div class="triv-outcome good"><div class="triv-outcome-team">Correct!</div><div class="triv-outcome-pts">+${game.points}</div></div>`
          : `<div class="triv-outcome bad"><div class="triv-outcome-team">Not this time</div><div class="triv-outcome-sub">It was ${esc(q.answer)}</div></div>`}
        <button class="primary-btn triv-solo-big" id="triv-solo-next">${last ? 'Final scores →' : 'Next →'}</button>`;
    } else {
      c.innerHTML = endHtml();
    }
  }

  function endHtml() {
    const rows = game.players.map((p, k) => ({ ...p, score: game.scores[k] }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    let rank = 0, lastScore = null;
    rows.forEach((r, k) => { if (r.score !== lastScore) { rank = k + 1; lastScore = r.score; } r.rank = rank; });
    const top = rows.filter(r => r.rank === 1);
    const headline = rows.length === 1 ? `${game.scores[0] / game.points} of ${game.questions.length} right`
      : top.length > 1 ? 'It’s a tie!' : `${esc(top[0].name)} wins!`;
    return `<div class="triv-final">
        <div class="triv-final-trophy">🏆</div>
        <div class="triv-final-title">${headline}</div>
      </div>
      <div class="triv-board">${rows.map(r => `
        <div class="triv-board-row" style="border-left-color:${esc(r.color)}">
          <span class="triv-board-rank">${r.rank}</span>
          <span class="triv-board-crest">${esc(r.crest)}</span>
          <span class="triv-board-name">${esc(r.name)}</span>
          <span class="triv-board-score">${r.score}</span>
        </div>`).join('')}</div>
      <div class="triv-host-foot">
        <button class="primary-btn" id="triv-solo-again">Play again</button>
        <button class="secondary-btn" id="triv-solo-done">Done</button>
      </div>`;
  }

  $('triv-solo-content').addEventListener('click', e => {
    if (!game) return;
    if (e.target.closest('#triv-solo-ready')) { game.stage = 'question'; render(); return; }
    const choice = e.target.closest('[data-solo-choice]');
    if (choice && game.stage === 'question') {
      game.chosen = +choice.dataset.soloChoice;
      const q = game.questions[game.i];
      const right = game.chosen === q.correctIndex;
      if (right) game.scores[game.i % game.players.length] += game.points;
      game.stage = 'reveal';
      render();
      const S = window.TriviaShow;
      if (S) { S.play(right ? 'correct' : 'wrong'); if (right) S.confetti?.(); }
      try { navigator.vibrate?.(20); } catch {}
      return;
    }
    if (e.target.closest('#triv-solo-next')) {
      window.TriviaShow?.clearConfetti?.();
      game.chosen = null;
      if (game.i + 1 >= game.questions.length) {
        game.stage = 'end';
        render();
        window.TriviaShow?.play('fanfare'); window.TriviaShow?.confetti?.(true);
        return;
      }
      game.i += 1;
      game.stage = game.players.length === 1 ? 'question' : 'pass';
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (e.target.closest('#triv-solo-again')) {
      window.TriviaShow?.clearConfetti?.();
      socket.emit('triv:solo-deal', { names, config: { each, categories: [...pickedCats] } });
      return;
    }
    if (e.target.closest('#triv-solo-done')) { quit(); }
  });

  function quit() {
    window.TriviaShow?.clearConfetti?.();
    game = null;
    showScreen('triv-home');
  }
  $('triv-solo-quit').addEventListener('click', () => {
    if (game && game.stage !== 'end' && !confirm('End this game?')) return;
    quit();
  });
})();
