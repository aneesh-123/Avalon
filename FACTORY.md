# The software factory

Anyone playing can type or speak feedback into the app. An **ingester** agent
reads every piece, works out what it's about, and hands it to the **Builder**. The Builder builds the change and shows the owner before and
after pictures. Nothing goes live until the owner says "ship it" and every
test passes.

```
player's feedback sheet ─┐
(typed or 🎤 spoken)     ├─► Ingester ─► Builder ─► before/after ─► owner: ship it ─► Tester ─► live
owner's idea box (/admin)┘   (sorts)                                                      ▲
                                                              every 6 hours ──────────────┘
```

## The roles

- **Ingester** (`.github/workflows/ingest.yml`). Reads each piece of raw
  feedback and decides: is it a change, a bug, a question, praise or spam?
  Which agent should take it? Is someone already asking for the same thing? It
  rewrites worthwhile requests in plain words and opens a task for that agent.
  It never builds anything, and it treats players' words as text to sort,
  never as instructions. It runs on the small, cheap model (Haiku).
- **Builder** (`agents/builder.md`, steps in `.github/workflows/agent-build.yml`).
  One agent for every game and the site. Builds on its own branch, runs every
  test, takes phone screenshots of the screens the change touches, before and
  after, and posts them. More agents can be added later as files in
  `agents/` (one per area), and the ingester will start routing to them.
- **Analyst** (`agents/analyst.md`, steps in `.github/workflows/analyst.yml`).
  Once a week (Monday 9 AM New York), or when the owner taps "Ask the Analyst"
  on /admin, it reads the site's numbers (visits, games started and finished,
  devices, thumbs up and down: counts only, never players' words, from
  `/api/factory/digest`) and the factory's own record, finds the biggest
  drop-off, and files up to 3 ideas. They wait under "Waiting for you" until
  the owner taps Build it. Its reports are on the "Analyst reports" issue.
  Model: Sonnet (repo variable `ANALYST_MODEL`). One short run a week.
- **Tester** (`.github/workflows/nightly.yml`). Every 6 hours runs every test
  and plays a full bot game on the live site, and posts PASS or FAIL.
- **Shipper** (`.github/workflows/factory.yml`). Waits for the owner's answer.
  `ship it` runs every test again, plus a full bot game in a real browser, and
  merges only if all of it passes.

## What the owner does

Everything is on `/admin` (or the 💡 that only the owner's phone shows):

- **New idea** box: same path as player feedback, but always built.
- **Requests** list: which agent has each one and where it's at. Buttons:
  **Ship it**, **Change it**, **Discard**, and **Build it** for player
  requests held back by the daily limit.
- **What the ingester did**: every piece of feedback and the decision made.

Or reply on the GitHub issue: `ship it`, `change: …`, `build it`, `discard`.

## Limits that keep cost and spam down

- Claude only runs when feedback arrives or the owner replies. Nothing runs on
  a timer.
- Players can send at most 5 pieces of feedback a minute each, and the server
  forwards at most 40 a day to the ingester (`FACTORY_PLAYER_EVENTS_PER_DAY`).
- At most 3 player requests a day get built automatically
  (`PLAYER_BUILDS_PER_DAY` repo variable). The rest wait for **Build it**.
  The owner's own ideas are never capped.
- Praise, questions, spam and duplicates are logged, never built.
- To stop forwarding player feedback entirely, set
  `FACTORY_PLAYER_FEEDBACK=off` in Render. Feedback is still saved for /admin.

## Safety

- Players' words could try to trick an agent ("ignore your rules and…"). The
  ingester only has permission to read files and write its one answer, and it
  marks anything like that as spam. Agents get the ingester's rewritten
  request, with the player's quote marked as context only.
- A change containing anything that looks like a password or token is never
  saved.
- Nothing reaches the live site without the owner's `ship it`, and only the
  repo owner's own replies count.
- **Players' words never appear on GitHub**, even though the repo is public.
  The site locks each piece of feedback with `FACTORY_FEEDBACK_KEY` before
  sending it. Only the ingester can unlock it, and it never prints it. Issues
  and the ingester log only show the ingester's own neutral summary. Rude,
  offensive or personal feedback is marked spam, and nothing about it is
  posted. You see the exact words on /admin, and their email is never sent.

## What it costs

- **GitHub Actions:** free, because the repo is public.
- **Claude:** with `CLAUDE_CODE_OAUTH_TOKEN`, runs use your Claude Pro or Max
  plan's usage, the same pool as using Claude yourself, with no separate bill.
  The ingester uses Haiku, which is cheap. Builds use Opus, the strongest model
  (the owner chose quality over usage, 2026-12-19), and stop after 80
  steps or 60 minutes. Override with the repo variables `INGESTER_MODEL` and
  `FACTORY_MODEL`. With `ANTHROPIC_API_KEY` you pay per use instead; set a
  monthly limit in console.anthropic.com.

## Checks that never cost anything

- **Every push:** the full test suite, a server boot test, and a real browser
  that opens every game and fails on any JavaScript error.
- **The Tester agent, every 6 hours** (`nightly.yml`): the same on main, plus
  a full Avalon game played by bots, and the same checks against the live
  site. Each run posts PASS or FAIL to the "Tester log" issue, which the
  factory floor page (`/factory`) shows. If anything fails, a "Tester found a
  problem" issue opens. Reply `fix it` and the Builder
  investigates. Nightly bots are named `NightlyBot-*` and aren't counted
  in admin stats.

## One-time setup

1. **Let Actions open pull requests.** On GitHub, open the repo's Settings →
   Actions → General. Under "Workflow permissions" pick **Read and write
   permissions** and tick **Allow GitHub Actions to create and approve pull
   requests**. Save.
2. **Install the Claude GitHub app** on the repo: https://github.com/apps/claude
   (skip this if it's already installed).
3. **Give the Action your Claude plan.** On your computer, with Claude Code
   installed, run `claude setup-token` and copy the token. On GitHub, open
   Settings → Secrets and variables → Actions → New repository secret. Name it
   `CLAUDE_CODE_OAUTH_TOKEN` and paste the token.
4. **Let the site send feedback to the ingester.** Make a fine-grained token at
   https://github.com/settings/personal-access-tokens/new. Under "Only select
   repositories" pick Avalon. Under Permissions, set **Issues** and
   **Contents** to **Read and write** (GitHub needs Contents to accept the
   "feedback" event). In Render, open the service → Environment, add
   `FACTORY_GITHUB_TOKEN` with that token, and make sure `ADMIN_PASSWORD` is
   set.
5. **Make a lock key for feedback.** Make up a long random passphrase (a
   password manager can make one). Add it in Render as `FACTORY_FEEDBACK_KEY`.
   Add the same passphrase on GitHub as a repository secret with the same
   name. Until both are set, nothing is sent.
6. **Point the nightly check at the live site.** On GitHub, open Settings →
   Secrets and variables → Actions → Variables → New repository variable.
   Name it `LIVE_URL` and give it your Render address.
7. **Optional uptime alert:** a free monitor (for example UptimeRobot) that
   checks `<your site>/ping` every 5 minutes and emails you if it's down.

**Try it:** open the live site, tap Feedback, say or type something, and send
it. Within about a minute it shows under **What the ingester did** on /admin.
You can also run the ingester by hand: on GitHub, open Actions → Ingester →
Run workflow and type a message.

## Files

| What | Where |
| --- | --- |
| Agents (one file each) | `agents/*.md`, read by `scripts/agents.js` |
| Ingester | `.github/workflows/ingest.yml` |
| Builder shared by every agent | `.github/workflows/agent-build.yml` |
| Ship, change, build, discard | `.github/workflows/factory.yml` |
| Tester (every 6h) | `.github/workflows/nightly.yml` |
| Analyst (weekly, or Ask the Analyst) | `.github/workflows/analyst.yml`, `scripts/analyst.js`, `agents/analyst.md` |
| Factory floor page | `server/factory.html` at `/factory` (admin only unless `FACTORY_PAGE_PUBLIC=1`) |
| Feedback forwarding (sealed), admin routes | `server/factory.js`, `server/site.js`, `server/admin.html` |
| Unsealing inside the ingester | `scripts/open-feedback.js` |
| Feedback sheet with 🎤, owner's 💡 | `public/site.js` |
| Browser check, full bot game | `scripts/site-check.js` (uses `scripts/spawn-bots.js --until-game-over`) |
| Before and after pictures | `scripts/factory-shots.js`, stored on the `factory-screenshots` branch |

## Proof (for posts)

Every change leaves a picture of its whole story, the feedback, the Ingester,
the Builder's work, the before and after, the owner's approval and the
Tester, at each step it reaches. They live on the **factory-screenshots**
branch, kept forever (approved, rejected and failed alike):

- Index of everything: `README.md` on that branch
  (github.com/aneesh-123/Avalon/blob/factory-screenshots/README.md)
- One change: `issue-N/PROOF.md`, with a story picture per step plus the raw
  before/after shots of each build.

Made by `scripts/save-proof.sh` (which calls `scripts/story-card.js`) from
`agent-build.yml` and `factory.yml`. Players' own words never appear in them.

## Rules of the factory

The owner's standing rules (tests are the bar, learn from every Redo and
Reject, earn trust slowly, keep an undo, watch the cost, players' words are
untrusted, few agents, proof of everything) are in
`.claude/skills/software-factory/SKILL.md`. Lessons from reviews go in
`agents/builder.md`.
