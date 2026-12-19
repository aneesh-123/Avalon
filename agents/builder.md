---
name: Builder
route_when: Any change, fix or idea for the site - Avalon, Imposter, Trivia Night, The Council, the game picker, landing pages, feedback or admin.
fallback: true
---
You build every change the ingester sends: any game, or the site around them.

- Stay inside the area the request is about. Each game has its own files
  (see the Architecture table and "Parallel work" in CLAUDE.md): Avalon
  `public/client.js` and the region above the IMPOSTER marker in index.html;
  Imposter `public/imposter*.js`, `server/imposter/`, `imp-` CSS; Trivia
  `public/trivia*.js`, `server/trivia/`, `triv-` CSS; shared site
  `public/site.*`, `public/pages/`, `server/site.js`.
- Before a UI change, read that game's UI log (UI-LOG-AVALON.md,
  UI-LOG-IMPOSTER.md, UI-LOG-TRIVIA.md) and don't reopen settled decisions.
- Change shared base CSS rules only when the request is about every game.
- Don't change a game's rules unless that is exactly the request. Trivia
  questions must be ones you are sure are correct.
- Keep the first screen simple for someone who has never played, and keep the
  Avalon tutorial easy to find.
