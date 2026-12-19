# Game Night — Avalon & Imposter

A party-game web app. One Node/Express server, Socket.IO for realtime, static
client in `public/`. Three games share the app behind an opening game-picker
screen: **Avalon** (The Resistance: Avalon), **Imposter** and **Trivia Night**.
(Secret Hitler was removed 2026-10-05 over its non-commercial license; it's in
git history before that date.)

## Running it

```bash
npm start          # server on http://localhost:3000
npm test           # jest, tests/
npm run test:all   # jest + server boot smoke test
node scripts/spawn-bots.js --players=5 --seats-for-you=1
node scripts/spawn-imposter-bots.js --players=5 --seats-for-you=1 --url=http://localhost:3001
```

`spawn-bots.js` opens headed Playwright windows that create a room, join, ready
up, and play with randomized choices — leaving `--seats-for-you` seats open for
a human. Useful flags: `--players=N`, `--night-round=1`, `--roles=a,b`,
`--evil=N`, `--url=`. Set `BOTS_HEADLESS=1` to run without windows.
`spawn-imposter-bots.js` is the Imposter equivalent (`--imposters=N`,
`--rounds=2`, `--roles=detective,jester,…`, `--discussion-secs=N`).
`spawn-trivia-bots.js` creates a Trivia room run by a bot quizmaster, fills it
with bot teams, and prints a `JOIN URL:` for you to play (`--mode=auto` for no
host). With `--room=CODE` it only adds bot teams to a room you're hosting.

Requires `.env` with `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (gitignored).
Rooms persist to Supabase and are restored on boot — see `server/db.js`.

## CI — don't break Avalon

`.github/workflows/ci.yml` runs on every push and PR to any branch: `npm ci`,
the jest suite, then `npm run test:smoke`. Avalon is the regression net for the
whole repo, so an Imposter or shared-file change that breaks it fails CI.

- **`tests/integration.test.js`** boots a real Socket.IO server and plays full
  games through real clients. It is the only suite that catches wire-level
  breakage (bad payloads, wrong broadcast targets, unregistered events).
- **`scripts/smoke-test.js`** boots the actual `server.js` and fetches
  `/`, `/client.js`, `/style.css`, `/socket.io/socket.io.js`. It is the only
  check that catches a server that fails to start.
- CI has no `.env`. The jest suites mock `server/db.js`; the smoke test injects
  a dummy unreachable `SUPABASE_URL` because `db.js` throws at import without
  one. **If you make `db.js` load eagerly in more places, CI will break.**
- **`tests/robustness.test.js`** covers malformed payloads, seat takeover by
  name, and reconnect edge cases for both games.
- Register socket handlers through `guardedOn` (`server/safeSocket.js`), never
  bare `socket.on`. Socket.IO runs listeners in a `nextTick`, so a throw in one
  is uncaught and kills the process — every game on the server at once.
- A room whose players have *all* dropped is kept for `EMPTY_ROOM_GRACE_MS`
  (30 min) before deletion: phones drop their socket whenever the app is
  backgrounded. An explicit "Leave game" from everyone still deletes at once.
- `npm run hooks:install` enables a pre-push hook that runs the suite locally.
  Undo with `npm run hooks:uninstall`; bypass once with `git push --no-verify`.

Tests must stay deterministic — roles are assigned randomly, so never assume a
particular player is evil, is the leader, or holds a token. Derive it from the
emitted state (see `playQuest` in the integration suite).

## Architecture

| Layer | Avalon | Imposter | Trivia Night |
| --- | --- | --- | --- |
| Client logic | `public/client.js`, `public/tutorial.js`, `public/avalon-help.js` | `public/imposter.js` | `public/trivia.js` |
| Server logic | `server/socketHandlers.js`, `gameEngine.js`, `roles.js`, `state.js` | `server/imposter/` | `server/trivia/` |
| Room store | `server/rooms.js` | `server/imposter/rooms.js` | `server/trivia/rooms.js` |
| Socket events | bare names (`create-room`, `team-vote`) | `imp:` prefix (`imp:create-room`) | `triv:` prefix (`triv:buzz`) |
| CSS prefix | `#screen-*`, game-specific classes | `imp-` prefix, `#screen-imp-*` | `triv-` prefix, `#screen-triv-*` |

Trivia's screens sit under the `TRIVIA NIGHT SCREENS` marker at the end of
`index.html` and its CSS at the end of `style.css`. Its question bank is
`server/trivia/questions.js` — curated, never generated mid-game. Its buzzer
ranks by the tap time stamped on the phone (clock-synced via `triv:clock`),
not packet arrival; see the comment block at the top of `server/trivia/engine.js`
before changing it. Invite links use `?room=CODE&game=trivia`.

`public/ask.js` is the game-agnostic "Ask a question" sheet: a game hands it a
curated list of questions and answers (Avalon's is `public/avalon-help.js`) and
it matches what players type, typos and dictation slips included. No AI service.

Shared by both: `public/index.html` (every screen lives here), `public/style.css`,
`server.js`, `server/db.js`.

Screens are `<div class="screen">` blocks toggled by an `active` class; only one
is visible at a time.

## Parallel work — file ownership

Avalon and Imposter are being worked on **concurrently in separate worktrees**.
Both branch from `claude/admiring-hypatia-2qxd5`. To keep the merge clean, stay
inside your lane:

**If you own Avalon**, you may edit `public/client.js`, `public/tutorial.js`,
`server/socketHandlers.js`, `gameEngine.js`, `roles.js`, `state.js`, `rooms.js`.
Never touch `public/imposter.js` or `server/imposter/`.

**If you own Imposter**, you may edit `public/imposter.js` and `server/imposter/`.
Never touch `public/client.js`, `public/tutorial.js`, or the Avalon server files.

**In the shared files**, edit only your own game's region:

- `public/index.html` — Imposter owns everything under the
  `<!-- ═══ IMPOSTER GAME SCREENS ═══ -->` marker. Avalon owns everything above it.
  Neither should restructure the game-picker block at the top.
- `public/style.css` — Imposter owns `imp-` prefixed rules and `#screen-imp-*`.
  Avalon owns the rest. **Append new rules to the end of your own region rather
  than editing shared base rules** (`.screen`, `.btn`, `:root` variables) —
  changing a shared rule is the one thing guaranteed to conflict.
- `server.js`, `server/db.js` — neither side should need changes. If you do, say
  so rather than editing silently.

Rebase on the base branch whenever you land a chunk. Don't let the branches
diverge for days.

## Conventions

- No build step and no framework — plain ES modules, vanilla DOM, hand-written
  CSS. Don't introduce a bundler or a UI library.
- There are no CSS custom properties — colors are hardcoded hex throughout.
  The palette is gold `#c9a96e` (with `…0d`/`…22`/`…55` alpha suffixes for
  washes and borders) on near-black, dim gold `#5a4a2a` for muted text.
  Match the surrounding values rather than introducing a new scale.
- Server is authoritative for all game state. The client renders what it's told
  and never decides outcomes — role assignment, vote tallies, and win conditions
  are server-side only.
- Player identity survives reconnects via a token (`claim-slot` / `rejoin-room`).
  Preserve that when touching connection logic.

## Invite links

A lobby is shareable as `<origin>/?room=CODE`. On load, `client.js` reads the
param and drops the guest straight onto the join screen with the code filled in.

The scheme carries an optional `game` param — **absent or `avalon` means
Avalon**. If Imposter adds invite links, use `?room=CODE&game=imposter`;
Avalon's handler already ignores any link whose `game` isn't Avalon, so the two
won't fight over the same query string.

Avalon and Imposter room codes live in separate stores, so a bare code is
ambiguous — always include `game` on the Imposter side.

## UI iteration

UX decisions from interactive polish sessions are logged per game, in
`UI-LOG-AVALON.md` and `UI-LOG-IMPOSTER.md`. They're split so the two streams
never append to the same line range and conflict on merge — write only to your
own game's file. Read it before proposing UI changes so settled questions don't
get reopened; append when a decision is made, including things deliberately
rejected or left alone.

## Public site

- `server/site.js` registers the public-site routes: `/avalon`, `/imposter`,
  `/trivia` landing pages (`public/pages/`, written for search engines),
  `robots.txt`, `sitemap.xml` (uses `SITE_URL`), `POST /api/visit`,
  `POST /api/feedback` and the password-protected `/admin` (`ADMIN_PASSWORD`,
  page in `server/admin.html` so it's never served statically).
- `server/metrics.js` counts visits, games started/finished and feedback into
  the `site_events` / `site_feedback` tables (`supabase/site-metrics.sql`).
  Games are counted from `db.saveRoom` via `observeRoom`, so any game that
  uses `state: 'playing'` and `phase: 'game-over'` is counted for free. It
  must never require `db.js` (tests mock it).
- `public/site.js` + `public/site.css` are shared by every page: the visit
  beacon, `/?play=<game>` shortcut, and the feedback sheet. Any element with
  `data-feedback` (optionally `="imposter"` etc.) opens it.
- The **software factory** (`FACTORY.md`): player feedback and the owner's
  /admin ideas go to the ingester (`.github/workflows/ingest.yml`), which
  routes each to an agent in `agents/` (one .md per agent). Agents build via
  `agent-build.yml` on `factory/issue-N`; `factory.yml` merges only on the
  owner's "ship it". `nightly.yml` checks main and the live site daily.
  `scripts/site-check.js` (every game in a real browser, plus an optional full
  bot game) runs in CI too.
- Working on the factory? Follow `.claude/skills/software-factory/SKILL.md`
  (the owner's rules, including keeping proof pictures of every step).
- Hosting is Render via `render.yaml` (always-on web service; Socket.IO needs it).
