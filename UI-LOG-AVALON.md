# UI Log — Avalon

Running record of UX decisions from interactive polish sessions. The point is
that settled questions stay settled — including the ones where the answer was
"leave it alone."

Append newest at the bottom. Keep entries short: what changed, why, and what was
considered and rejected.

Format:

```
## YYYY-MM-DD — Screen or area
**Change:** what was done
**Why:** the reasoning or the user's words
**Rejected:** alternatives considered and why they lost (omit if none)
```

---

## 2026-08-02 — Session start

**Change:** Nothing yet. Established parallel-work split — Avalon and Imposter
polished concurrently in separate worktrees, both branched from
`claude/admiring-hypatia-2qxd5`. File ownership rules in `CLAUDE.md`.

**Rejected:** Building Secret Hitler as a third parallel stream. It's a new-game
build rather than UI polish, and it would have had to touch every shared file
(`index.html`, `style.css`, `server.js`, room routing) while two other streams
were editing them. Deferred until Avalon and Imposter are merged.

**Rejected:** Running the two streams as subagents inside one session. There's a
single browser pane per session, so the user couldn't watch the app they're
giving feedback on, and two agents writing `style.css` in one worktree would
clobber each other.

## 2026-08-02 — Lobby: shareable invite link

**Change:** Host's lobby gained a "Copy invite link" button producing
`<origin>/?room=CODE`. Guests opening that link land directly on the join screen
with the code prefilled, so the only thing they type is a name.

**Why:** Reading a 5-character code aloud is the slowest part of starting a
game, and it's error-prone over a group chat.

**Rejected:** Auto-joining straight from the link without a name prompt. The
server keys identity on name plus token, and silent joins would make the lobby
fill with unnamed players. One field is a fair price.

**Rejected:** Clipboard API alone. It needs a secure context, and on game night
people reach the host over a LAN IP on plain http — which isn't one. Falls back
to a hidden textarea + `execCommand`, then to `prompt()` so the link is never
stranded.

**Note:** Following a fresh invite clears any saved session for a *different*
room, otherwise the auto-rejoin on connect would drag the guest back to the room
they last played. Reopening a link for the room you're already in still resumes.

## 2026-09-12 — Absence stops interrupting the table

**Change:** Removed the full-screen pause overlay. Presence now rides inside the
`phase-update` payload (`disconnected`), and a new status bar under the meta row
says who the game is waiting on and why — *"Waiting on Dan to vote"* — with a
"disconnected" tag only when the person holding things up is actually away.

**Why:** The overlay changed the UI for everyone and turned a dropped phone into
the table nagging someone to rejoin. Its only job was preventing actions while a
player couldn't act — and it never did that: no server handler checked
`room.disconnected`. The completion gates already require every player's vote,
so the protection was structural all along and the modal was pure interruption.

**Rejected:** Keeping a smaller pause banner. If nothing is blocked, a
disconnect is a footnote; the status bar stays silent unless the game genuinely
cannot advance.

**Note:** "Leave game" lived only on that overlay. It now sits in the status bar,
keeping its two-tap confirm.

## 2026-09-12 — Shot clock

**Change:** Optional per-room rule (lobby toggle, default off). Any player can
call for a clock during team-select or team-vote; at a majority a visible
countdown starts. The blocked action happening cancels it.

- **team-select expiry** — proposal skipped, leadership passes, **counts as a
  rejection**.
- **team-vote expiry** — missing votes filled as **approve**, marked as
  clock-filled in the tally.
- **quest-vote** — no clock, ever.

**Why:** Rounds stalled with no way to apply pressure.

**Rejected:** Defaulting missing team votes to reject. Five consecutive
rejections hands evil the game, so an absent player could lose it for Good
without anyone choosing that. Approve has no equivalent doomsday counter.

**Rejected:** A clock on quest votes. Only evil players get a Fail button, so
any default either neuters a slow evil player or leaks alignment from the
outcome. There is no honest default.

**Decision (user):** Clock expiry on team-select *does* count toward the five
rejections. Without it the clock has no teeth.

## 2026-09-12 — Buttons that stopped working until refresh

**Change:** The client now handles the full socket lifecycle. It re-registers on
*every* connect rather than only the first, force-resyncs state afterwards,
shows a "Reconnecting…" banner while down, and recovers automatically when the
server reports a `desync`.

**Why:** Socket.IO reconnects under a new socket id. Until the server re-mapped
it, every action hit `getRoomOf(socket.id) === undefined` and was dropped
silently — a dead button indistinguishable from a working one. The server's
`request-sync` handler existed but the client never called it.

**Note:** Those silent `if (!room) return;` guards now emit `desync` instead of
vanishing, so the client can repair itself rather than the player refreshing.

## 2026-09-12 — Server crash from one malformed payload

**Change:** `create-room` validates the campaign table; `propose-team` guards
the lookup.

**Why:** Found while testing — a `create-room` with `campaignsConfig: null` was
stored happily, then dereferenced during `propose-team`, throwing an unhandled
exception that **killed the process and every game on it**. Serious for a public
deployment: any client could end everyone's game night with one bad payload.

**Still open:** There is no process-level guard, so a different unhandled throw
could still take the server down. Worth considering before going public.

## 2026-09-12 — Role dealing is genuinely random (verified, no change)

**Change:** None — checked on request.

`assignRoles` uses a correct Fisher-Yates shuffle. Ran 200,000 five-player deals
and tallied seat×role frequency: chi-square **28.62 on 16 df**, against a p=0.001
critical value of ~39.3. Uniform. Seat-to-seat repeat rate across consecutive
games also matched expectation.

The perception is a real statistical intuition trap: with 5 players, the chance
that *at least one person* repeats their role from the previous game is
1 − (4/5)^5 ≈ **67%**. Two games in three will feel "not random" while being
exactly random.

## 2026-09-13 — Six new roles

**Change:** Added Cleric and Untrustworthy Servant (good), Lunatic, Brute,
Trickster and Revealer (evil).

**Why:** More variety without touching the alignment model.

Each one fits an existing seam, which is why they were cheap:

| Role | Where it lives |
| --- | --- |
| Cleric | `buildKnown` — learns if the first leader is good or evil |
| Untrustworthy Servant | `buildKnown` — the Assassin is shown them |
| Lunatic | `canPlayQuestCard` — cannot pass |
| Brute | `canPlayQuestCard` — cannot fail after quest 3 |
| Trickster | `ladyReading` — the Lady always reads them good |
| Revealer | `gameState` — outed publicly once three quests resolve |

**Note:** `startGame` now calls `beginGame()` *before* sending role information.
The Cleric's fact is about the first leader, and `currentLeaderIndex` did not
exist until after roles went out.

**Note:** The good/evil test was hardcoded as `isEvil(role)` in seven places.
Two of those became `canPlayQuestCard` and `ladyReading`. This is deliberate
groundwork: Lancelot needs alignment to be mutable per-player, and shrinking the
number of places that derive it from the role name is most of that work.

**Rejected:** Lancelot itself. It is the only proposed role whose allegiance
changes mid-game, which means `player.alignment` has to become real state. Worth
doing as its own step rather than smuggling it in here.

**Note:** Only the original eight roles have painted portraits. The new six use
their emoji on a gradient instead of requesting an image that isn't there —
previously that was twelve 404s per render and a hidden broken image.

## 2026-09-13 — Role descriptions in the picker

**Change:** Every role now carries its description. Hover reveals it on pointer
devices; an ⓘ button reveals it on touch. Below the grid, a summary strip lists
only the roles you have actually chosen, one line each.

**Why:** The picker previously showed a description *only* for locked and filler
roles — Merlin, Assassin, Loyal Servant, Minion. The four roles you actually
have to decide about were the only ones you could not read about, because
clicking them toggled them instead.

**Rejected:** Showing all descriptions inline. Fourteen roles of body text is
exactly the wall the request was trying to avoid.

**Note:** ⓘ is a separate hit target with `stopPropagation`, so reading about a
role can never toggle it by accident. Verified.

## 2026-09-13 — Quick start

**Change:** After choosing a player count, one button accepts the recommended
setup and jumps to the name field. The sections stay visible and editable
underneath. A live one-line preview shows what it will pick.

**Why:** The evil count and quest table were *already* computed correctly by
`defaultEvilCount()` and `defaultTeamSizes()`. Setup was not a configuration
problem — it was four "Continue" taps past defaults that were right to begin
with.

**Note:** Roles were the one thing with no default (`activeToggles.clear()`).
Quick start seeds Percival + Morgana, adding Mordred at 7+.

## 2026-09-13 — Quest requirements are visible before the quest

**Change:** The campaign track marks quests needing two fails, every dot carries
a tooltip with team size and fails needed, and the phase header spells it out
during team selection.

**Why:** Team size was shown; fails-needed was not, appearing only in the
history popup *after* a quest resolved. At 7+ players quest 4 needs two fails —
the most strategically important fact on the board — and nothing said so until
it was over.

## 2026-09-15 — QR code to join

**Change:** The lobby now shows a QR code as the primary way in, captioned
"Scan to join". Copy-link demotes to "Or copy the invite link" underneath.

**Why:** Copy-link needs a channel — paste into a group chat, everyone unlocks
a phone, finds the message, taps. A QR needs nothing: hold up the screen and
five people point cameras at it. For people in the same room, which is the whole
use case, it is strictly faster.

**Rejected:** Vendoring a client-side QR library into `public/`. `CLAUDE.md`
says no bundler and no UI library, and a hand-rolled encoder is not worth it —
QR needs Reed-Solomon error correction and masking to be correct. Generating
server-side and serving SVG keeps the client a plain `<img>`.

**Rejected:** A third-party QR image API. It would leak every room's invite URL
to someone else's server, and add an outage we do not control.

**Note:** The client passes the URL to encode rather than the server deriving
it. Only the client knows the origin players actually reached the app on — a
LAN IP on game night, Render in production, localhost in dev.

**Note:** `/qr` refuses to encode anything whose host is not the requesting
host. Without that the endpoint is an open QR generator pointing anywhere, which
is a phishing primitive given people scan these without reading them.

**Note:** On localhost the lobby says so explicitly rather than showing a code
that silently resolves to the scanner's own machine.

**Note:** `qrcode` is declared in `dependencies`, not installed ad hoc. It runs
at server boot, so a missing declaration would fail Render's `npm ci` deploy.

## 2026-09-15 — A room outlives its game

**Change:** Game over now offers the host "Play again — same room". The room
returns to its lobby keeping its code, its people and its settings. Everyone
else lands back in the lobby rather than the home screen.

**Why:** Verified the old behaviour first — played a game to completion, had all
five players tap through the game-over screen, then tried the same code:
**"Room not found."** Every player tapping "← New Game" fired `leave-game`, and
once the last one left the room was deleted from memory and the database.

That meant the invite link died after exactly one game — and with the QR shipped,
the host would have had to hold up a fresh code every single round.

**Note:** `resetToLobby()` clears every accumulated field explicitly rather than
spreading a fresh object. A field added to the engine later then shows up as a
visible stale-state bug instead of silently leaking into the next game. There is
a test asserting all eighteen of them.

**Note:** Players in `disconnected` are dropped on replay — they left during the
game. Whoever is still present starts the next one un-readied.

**Rejected:** Letting anyone trigger the replay. Mid-game it would be a reset
button any player could hit, so it is host-only and only at `game-over`.

## 2026-09-15 — Host can change the setup from the lobby

**Change:** The host gets a collapsed "Host settings" panel in the lobby —
player count and the good/evil split, adjustable while people gather. Changing
anything un-readies everyone. Plus a ✕ to remove a player.

**Why:** Someone says they are in, then drops out. Previously the only fix was
tearing the room down and resharing a link — and now a QR everyone had scanned.

**Note:** The target can never drop below the people already seated; the error
says to remove someone first rather than leaving an unstartable lobby with no
explanation. It also cannot drop below 5, which is Avalon's own floor.

**Note:** The client sends the whole setup on each change and the server
re-validates the split and the special-role counts. The steppers are a
convenience, not the authority.

**Rejected:** Allowing a kick mid-game. Roles are in play by then; removing
someone would strand a quest team. Lobby only.

## 2026-09-15 — Shot clock is always on

**Change:** Removed the lobby toggle. Every room has the shot clock.

**Why:** Requested. It was opt-in and therefore mostly off, which meant the
stall it exists to fix kept happening.

**Note:** Availability is still decided by phase, not by a setting — team-select
and team-vote only. Quest votes still never get one, because only evil sees a
Fail button and there is no honest default.

## 2026-09-15 — The host can edit the whole setup from the lobby

**Change:** "Edit roles & quests…" in the host panel reopens the create screen
as an editor, pre-filled from the room as it stands. Roles, the good/evil split,
quest sizes and fails-needed are all editable. Saving returns to the lobby and
un-readies everyone.

**Why:** The steppers only moved the player count and the evil split. Increasing
either without being able to touch the roles or quest table left a setup that
did not match the table.

**Rejected:** A second role picker inside the lobby. There would then be two
pickers and two sets of validation rules to keep in step. Reusing the create
screen means one of each; the name field and turn-order picker hide in edit mode.

## 2026-09-15 — Selected roles were silently discarded (bug)

**Change:** `create-room` built its payload by filtering against a hardcoded
`['Percival']` / `['Morgana','Mordred','Oberon']`.

**Why it mattered:** The six roles added on 09-13 were offered by the picker,
could be selected, showed a ✓ — and were then dropped at submit. Cleric,
Untrustworthy Servant, Lunatic, Brute, Trickster and Revealer could never
actually enter a game. Now derived from `GOOD_SPECIALS` / `EVIL_SPECIALS`, which
is what the picker itself renders from.

## 2026-09-15 — One validator for the whole setup

**Change:** `validateRoleConfig()` in `roles.js`, used by both `create-room` and
`update-settings`.

**Why:** Neither path checked that a special role actually exists. An unknown
name passed straight into `buildRoleList` and was dealt to a player as a role
with no rules, no description and no alignment — silently treated as good.

**Found by it:** `tests/integration.test.js` had
`goodSpecials: ['Merlin'], evilSpecials: ['Assassin']`. Both are added
unconditionally by `buildRoleList`, so every game in that suite dealt
**Merlin, Merlin, Loyal Servant, Assassin, Assassin** — a duplicate Merlin and a
duplicate Assassin, for as long as the suite has existed. Fixture corrected.

## Untrustworthy Servant — the delegation mechanic

The role shipped half-built: the Assassin was shown who the Untrustworthy
Servant was, and nothing else happened. That made it a pure handicap on Good —
Evil got a free "not Merlin" fact, the Servant got no decision, and the flavour
text promised something the code did not do.

Finished it. At the assassination phase the Assassin may hand the shot to the
Untrustworthy Servant instead of taking it. If the Servant names Merlin, Evil
wins and the Servant wins with them.

**Decided: a miss costs the Servant nothing.** They are Good, so when they miss,
Good wins and they win with Good. The alternative — the Servant personally loses
on a miss — was rejected: it punishes a player for a choice an enemy forced on
them, and it is hard to explain at a table. The role earns its place through
what it does to *Merlin's* behaviour all game (Merlin can no longer feel safe
around a confirmed-Good player), not through a punitive personal win condition.
The harsher variant is a one-line change at the `winner = 'good'` branch in
`socketHandlers.js`, noted in a comment there.

Other decisions:
- **Delegation is one-way and one-time.** Taking it back would make it a free
  look at the Assassin's confidence rather than a real commitment.
- **Delegation is public.** The Servant is outed by taking the shot. This costs
  nothing — it is the last action of the game.
- **Not offered when the Servant is absent.** Delegating to a disconnected
  player would stall the game on its final action with no way to advance. This
  does leak that the Servant is present, but only in the last moments.
- The picker UI is unchanged for an Assassin who keeps the shot; the delegate
  panel is a separate warm-accented block below it, deliberately not styled as
  part of the red assassination rail, because it is a different decision.

## Role art

All fourteen roles now have painted portraits. `public/images/roles/README.md`
carries the real spec (4:5, ~396x486, and the crop safe zone) — the old
"square 400x400" advice was wrong and matched none of the files.

## Role picker: the +/✓ badge sat on the role name

Long-standing, and easy to miss until a long name appeared. `.rc2-badge` is
absolutely positioned with `bottom: 2px`, but its nearest positioned ancestor
was `.rc2-circle` — whose box includes the caption underneath the portrait. So
the badge resolved against the bottom of the *tile*, not the bottom of the
*picture*, and landed on the text: "Untrustwo⊕ Servant", "Mordre⊕",
"Loyal Serv✓".

Fixed with a `.rc2-face` wrapper sized to the portrait, which the badge now
anchors to. The badge deliberately does **not** go inside `.rc2-portrait`
itself: that element is `overflow: hidden` with a 50% radius, so the circular
mask would clip the badge away.

Measured across all 20 tiles at 10 players: zero name/badge overlaps remaining.

## The quest stuck at "1/2 voted"

Reported from a live game: two players on a quest, both tapped a card, the
count stayed at 1/2 and the game could not continue.

Two separate causes, both the same shape — a handler refusing an action in
silence while the client had already moved on.

**1. A refused quest card vanished.** `canPlayQuestCard` returns false for a
Lunatic playing Pass (they must fail) and a Brute playing Fail after quest 3.
The handler's response was a bare `return`. Meanwhile the client set
`myQuestVote` the instant the button was tapped, so it showed "your vote is
hidden" for a vote the server never recorded. The phase never reached
quest-vote-ready, so the leader could never reveal. The game was unfinishable.

Fixed in three layers, deliberately — any one of them alone leaves a hole:
- `questCardRejection()` returns the *reason* a card is illegal, and
  `canPlayQuestCard` is now just its boolean face, so the two cannot drift.
- The handler emits `quest-vote-rejected` instead of returning in silence, and
  `quest-vote-ok` on every accepted card. **No path out of that handler is
  silent any more.**
- The client shows a card as cast only once the server acknowledges it, and
  disables cards the player's role cannot play, with the reason on the button.

The acknowledgement is the important half. Blocking the illegal tap is a nicety
that depends on the client mirroring a server rule correctly; the ack means that
even if the mirror drifts, the player finds out instead of being stranded.

Note that team voting never had this bug: it derives `iHaveVoted` from
`state.teamVotes[me]` — server truth. Quest voting tracked it locally because
the *values* are hidden during the phase. The ack restores the same guarantee
without revealing anyone's card.

**2. Reclaiming a seat lost the Assassin.** The socket-id remap was written out
twice, once per reconnect path, and the `claim-slot` copy stopped after
`proposedTeam`. `assassinId`, `ladyHolder`, `ladyUsed` and `killerId` kept
pointing at the dead socket, so `socket.id !== room.assassinId` refused the real
Assassin — in silence — and the assassination phase could never end.

Now one `remapPlayerId()` used by both paths. The test walks the whole room
object for surviving references to the old id rather than listing fields, since
listing fields is exactly what let this through: the existing test pinned the
three that were remapped.

## Changing a proposal after people have voted

Reported from a game: the leader could still change the team while people were
voting. The team itself was never swappable — `propose-team` only runs during
`team-select` — but the "↩ Change proposal" button was live, votes vanished
without explanation, and nothing said what had happened.

**First attempt, rejected after playing it:** lock the proposal once the first
other player votes. The reasoning was that withdrawing records no rejection, so
a leader could bail out of a vote going badly and the five-rejections-in-a-row
loss would stop applying.

That reasoning was wrong. **Votes are masked to `voted` for the whole phase** —
the leader sees who has voted, never how. There is nothing to react to, so
there is no dodge to close. Whatever the leader infers comes from the table
talking, which is the game, not an exploit.

**Settled behaviour:** the leader may withdraw at any point before the vote
resolves. Every vote cast is thrown away and the table votes again from
scratch; anyone who had already voted may vote the other way on the new team.
The round is over only when all five have voted on one proposal.

Supporting decisions:
- **`proposalId`** — a counter bumped by every proposal. The client keys its
  local "which way did I vote" on it instead of on the team, because a leader
  may withdraw and re-propose the *same* players, and that is still a new vote.
  Keyed on the team, the client would have carried the old vote across.
- **The withdrawal is announced**, with a count: "took back Ana, Ben. 2 votes
  already cast were cleared — you will vote again on the new team." The
  leader's own seeded approve is excluded from that count.
- **`canWithdrawProposal()`** stays in `state.js`, enforced by the handler and
  reported as `canWithdraw`, so the button and the rule cannot disagree even
  though the rule is now simply "the table is voting".

## 2026-09-30 — Tutorial cut to 7 steps, plus "Ask a question"

**Change:** The tutorial went from 10 steps (about 4 minutes) to 7 (about 2):
goal, flip your role, vote, play a quest card, pick what Merlin says, the
Assassin twist, and a three-line recap. Each step is one idea taught by doing
it, with two sentences at most. Mistakes on the Merlin question explain why and
let you try again.

Added an **Ask** helper: a bottom sheet where players type (or dictate) a rules
question in their own words. It lives on the Avalon home screen, in the lobby,
in the tutorial header and in the game's top bar. In a game it also answers
"what should I do now?" and "what's my role?" from that player's own screen.

**Why:** Aneesh wanted the tutorial "very simple, concise, but understandable",
and a way for anyone with a question to ask the app and be taught.

**Rejected:** An AI model behind Ask. It needs an API key, costs per question,
and can invent rules. The curated answers (`public/avalon-help.js`) work offline
and are always right; `public/ask.js` is game-agnostic so other games can hand
it their own list. Matching tolerates typos and dictation slips ("marlin").

**Rejected:** Keeping the Percival/Minion spotlights at the end of the
tutorial. Ask covers every role, including the six added specials.

**Note:** Ask never reveals hidden information. It reads only the player's own
role card and the public game state, the same things their screen shows.

## 2026-10-04 — The rulebook's setup, shown where you pick the player count

**Change:** The one-line quick-start preview became a small card under the
player count: "Avalon rules for 7 players", Good vs Evil, the five quest team
sizes as circles, and quest 4 marked "2 fails" at 7+. The roles Quick start adds
sit on their own line, as the app's pick rather than the rules'. When the host
customises, the Good/Evil split and the quest table each carry a one-line
"Avalon rules: …" reminder with **Use this** once changed (✓ while matching).

Ask learned the setup: "what's the proper amount of players", "setup for 8",
"how many good and bad people with ten" answer from the rulebook table for the
count named, or the count being set up (create screen, lobby, game).
`ask.js` now passes the typed question to answer functions for this.

**Why:** Aneesh: people don't know the per-round team sizes, the good/evil
split or how many fails a quest needs, and should see what the rules recommend
without being handed the whole rulebook.

**Rejected:** An AI model behind Ask, again — same reasons as 2026-09-30.
## 2026-10-04 — Dead or missing phones (all four games)

- **One phone can hold several players.** "Someone without a phone? Add them on
  this one" in the Avalon, Imposter and Secret Hitler lobbies adds an extra
  seat to the phone (`public/seats.js`). Each seat is a full copy of the app in
  a frame with its own socket and storage, so the games needed no server work.
  A bar along the bottom switches seats, always behind a "Pass the phone to …"
  curtain so nobody sees a role or vote that isn't theirs.
- **Phone died?** Any away player gets a "Play Sam on this phone" button
  (Avalon status bar, Imposter pause card, Secret Hitler table). It opens Sam's
  own seat on that phone, reclaimed by name.
- Trivia left alone apart from a lobby hint: a team plays from any of its
  phones, so a phoneless or dead-phone player just plays with their team.
- Fixed in passing: retaking a seat by name from a new phone (Avalon,
  Imposter) saved the session with no room, so the next reload lost the seat.
- **Everyone has to agree (Aneesh, same day).** To stop the shared phone from
  becoming a cheat, a seat changing hands needs every other phone at the table
  to tap Allow (`server/seatConsent.js`); one "Don't allow" stops it. That
  covers adding a second player to a phone already in the room, and retaking
  a seat mid-game by name from any device other than the player's own (so an
  incognito tab can't do it either). Getting back in on your own phone (token)
  is never asked about. A phone holding several seats votes once.

## 2026-10-04 — The Round Table theme

**Change:** Avalon now looks and sounds like a hall in Camelot. Everything lives in
two new files, `public/round-table.js` and `public/round-table.css`, scoped to
`body.rt-avalon` (set automatically while an Avalon screen is up), so the other
games never see it.
- **The table.** Players sit around a carved round table, with your own seat at the
  bottom. The leader taps people at the table to pick the team; chosen seats get a
  sword laid in front of them. Votes show as Aye/Nay tokens at each seat, quest
  cards pile face down in the middle, and the Assassin picks a target at the table.
  The lobby shows the same table, its chairs filling as people join.
- **Heraldry.** Each player gets a coat of arms generated from their name (always
  the same for the same name), following heraldry's metal-on-colour rule.
- **The hall.** Stone walls, a moonlit window, two banners, flickering torches and
  drifting embers behind every Avalon screen. The sword-in-the-stone is on the home screen.
- **Sealed orders.** The role placard is a letter sealed in red wax; tapping cracks
  the seal. Role cards and results are parchment scrolls.
- **Words.** Aye/Nay (with Approve/Reject underneath), "The crown is yours",
  "Shall this company ride?", "Camelot stands / falls".
- **Five candles** stand for the five-rejections rule; each rejected team snuffs one.
- **Sound.** Horns for a quest result and the end of the game, a bell when you get the
  crown, a seal cracking, cards turning, a blade for the assassination. All
  synthesised in the browser, so there are no audio files to license. 🔔 in the game
  bar mutes it (remembered per phone).

**Why:** Aneesh asked for it to feel like "we're Knights of the Round Table", and
to be surprised.

**Note:** The old background was a photo hotlinked from the Avalon video game's
store page. Not ours to use on a public site, so Avalon screens no longer show it.
The game picker and the other games still use it (shared rule in `style.css`).

**Note:** Table seats are `.pick-player` rows inside `#player-pick-list`, so the
bots in `scripts/spawn-bots.js` still play. If `round-table.js` fails to load, the
old lists come back.

**Rejected:** Gendered titles ("Sir", "Lady") on names. We don't know anyone's.

## 2026-10-04 — Round Table: readability pass

**Change:** Aneesh liked the look but couldn't read it: "too small and too faint…
less words is better, bigger, bolder words are better." Avalon's base type is now
19px (from 16), body text is upright semibold Crimson Text instead of italic IM Fell,
dim browns are brightened to cream/gold, and a dark column sits behind the content
so the hall art stays at the edges. Words were cut everywhere: "Pick 2 players",
"Team picked by Gwen", "Pick a card. It's secret.", "Approved!", "Quest Failed!",
"3 of 5 here". The status bar no longer repeats who we're waiting on (the table
shows it) unless that person is disconnected, and the clock tally hides at zero.
Header buttons fit on one row.

**Rejected:** Dropping the decorative fonts entirely. Cinzel stays for titles, where
it is large enough to read; only the small and italic text changed.

## 2026-12-19 — Royal typography, larger text (issue #19)

Avalon screens only: text is a warmer parchment (#efe2bd), headings and the
status/prompt line use Cinzel in a brighter gold, and main text is bigger
(status 1.25rem, game content 1.15rem). Layout and gold palette unchanged.
**Rejected:** a new decorative font (extra download); Cinzel is already loaded.
## 2026-12-19 — First-time pass: less on screen at once

**Change:** Aneesh asked for less clutter for people playing for the first time.
- **Create screen.** Player count, the rulebook card, your name, **Create Room**. One
  tap uses the recommended setup (same roles Quick start picked). The full editor
  (good/evil split, roles, Lady of the Lake, Night Round, campaign table, turn order)
  is behind a "Change roles & rules" link. Before, Quick start opened all of it.
- **Game header.** Five small buttons became three bigger ones: My role, Ask, ⋯.
  ⋯ holds Roles in this game, Who leads next, Call the clock, Sound, Leave game
  (still two taps). The status bar no longer shows Call the clock / Leave every
  turn; the clock row appears for everyone once someone calls it.
- **Lobby.** "Someone without a phone?" moved from a third big box above the table
  to a plain link under the player list.

**Left alone:** the rulebook setup card on the create screen (Aneesh asked for it),
the Tutorial and Ask buttons on the home screen, game rules.

- Idea #19 follow-up: owner couldn't see the first change. Raised base text to 1.3rem, status line to 1.5rem bold, brighter parchment `#fff3cf`, bold gold headings `#f2d58a` with a soft glow. Gold palette and layout unchanged.
