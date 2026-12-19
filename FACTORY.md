# The idea factory

Type a feature idea on your phone, and Claude builds it in the background,
shows you before and after pictures, and only puts it live after you say so
and every test passes.

## How it works

1. **Send an idea.** Open `/admin` on the live site (or tap the 💡 button that
   only your phone shows) and type it into **New idea**.
2. **Claude builds it.** The idea becomes a GitHub issue. A GitHub Action has
   Claude make the change on its own branch, runs every test, and takes phone
   screenshots of the same screens before and after.
3. **You look.** About 15 to 30 minutes later the issue gets a comment with the
   pictures. GitHub emails or notifies you. Your admin page shows
   **Ready for your OK** with buttons.
4. **You answer**, from the admin page buttons or by replying on the issue:
   - `ship it`: every test runs again, plus a full bot game in a browser. If
     all pass it merges to main and Render puts it live a few minutes later.
     If anything fails, nothing changes on the live site.
   - `change: make the buttons green too`: Claude revises it and posts new
     pictures.
   - `discard`: dropped, nothing changes.

Only your own GitHub account can trigger any of this, so a stranger commenting
on the public repo can't.

## Checks that never cost anything

- **Every push:** the full test suite, a server boot test, and a real browser
  that opens every game and fails on any JavaScript error.
- **Every night** (`nightly.yml`): the same on main, plus a full Avalon game
  played by bots, and the same checks against the **live** site. If anything
  fails, a "Nightly check failed" issue opens. Reply `fix it` on it and Claude
  investigates and posts a fix for your OK.
- Nightly bots are named `NightlyBot-*` and don't count in your admin stats.

## What it costs

- **GitHub Actions:** free. The repo is public, and public repos get unlimited
  free Actions minutes.
- **Claude:** runs only when you send an idea, reply `change:`, or reply
  `fix it`. Nothing runs on a timer.
  - With `CLAUDE_CODE_OAUTH_TOKEN`, runs use your Claude Pro or Max plan's
    usage, the same pool as using Claude yourself. There's no separate bill.
  - With `ANTHROPIC_API_KEY`, you pay per use from console.anthropic.com
    instead. Set a monthly spend limit there.
  - Each run stops after 80 steps or 60 minutes. The model is Sonnet unless you
    set a repo variable `FACTORY_MODEL` (for example `opus`).

## One-time setup

1. **Let Actions open pull requests.** On GitHub, open the repo's
   Settings → Actions → General. Under "Workflow permissions" pick
   **Read and write permissions** and tick **Allow GitHub Actions to create and
   approve pull requests**. Save.
2. **Install the Claude GitHub app** on the repo: https://github.com/apps/claude
   (skip this if it's already installed).
3. **Give the Action your Claude plan.** On your computer, with Claude Code
   installed, run `claude setup-token` and copy the token it prints. On GitHub,
   open Settings → Secrets and variables → Actions → New repository secret.
   Name it `CLAUDE_CODE_OAUTH_TOKEN` and paste the token.
4. **Let the admin page create issues.** Go to
   https://github.com/settings/personal-access-tokens/new and make a
   fine-grained token. Under "Only select repositories" pick Avalon, and under
   Permissions → Issues pick **Read and write**. In Render, open the service →
   Environment, add `FACTORY_GITHUB_TOKEN` with that token, and make sure
   `ADMIN_PASSWORD` is set.
5. **Point the nightly check at the live site.** On GitHub, open Settings →
   Secrets and variables → Actions → Variables → New repository variable.
   Name it `LIVE_URL` and give it your Render address, for example
   `https://game-night.onrender.com`.
6. **Optional uptime alert:** a free monitor (for example UptimeRobot) that
   checks `<your site>/ping` every 5 minutes and emails you if it's down.

## Files

| What | Where |
| --- | --- |
| Idea box and buttons | `server/admin.html`, routes in `server/site.js`, GitHub calls in `server/factory.js` |
| 💡 shortcut on your phone | `public/site.js` (only where /admin turned it on) |
| Build, ship and discard | `.github/workflows/factory.yml` |
| Nightly check | `.github/workflows/nightly.yml` |
| Browser check, full bot game | `scripts/site-check.js` (uses `scripts/spawn-bots.js --until-game-over`) |
| Before and after pictures | `scripts/factory-shots.js`, stored on the `factory-screenshots` branch |
