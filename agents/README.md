# The agents

Every piece of feedback from the app (players' feedback sheet, or the owner's
idea box on /admin) goes to the **ingester** first. It reads the raw words,
decides whether there's something to change, and hands it to an agent
below (today there is one, the Builder). That agent builds the change on its own branch and posts before
and after pictures, and nothing goes live until the owner replies "ship it".

Each `*.md` file here (except this one) is one agent. The ingester reads the
front matter to decide where to send things, and the agent reads the body as
its instructions. **To add, rename or retire an agent, add, edit or delete its
file.** Nothing else needs to change.

Front matter:
- `name` — what the owner sees ("Builder")
- `route_when` — one line telling the ingester what belongs here
- `fallback: true` — on exactly one agent: where the owner's own ideas go when
  nothing else fits
- `builds: false` — an agent that never builds, so the ingester never routes
  to it. Today that's the **Analyst** (`analyst.md`, run by
  `.github/workflows/analyst.yml`): once a week, or when the owner taps "Ask
  the Analyst", it studies the site's numbers and the factory's record and
  files up to 3 ideas that wait under "Waiting for you" until the owner taps
  Build it.

The ingester itself is `.github/workflows/ingest.yml`; the build steps all
agents share are `.github/workflows/agent-build.yml`. See FACTORY.md.
