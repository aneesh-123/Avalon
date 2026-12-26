# Trivia Night — UI log

Decisions from building and polishing Trivia Night. Append here (not the
Avalon or Imposter logs) when a UI question is settled, including things
deliberately rejected.

## 2026-09-29 — first build

- **Theme follows Avalon, not Imposter.** Gold `#c9a96e` on near-black, navy
  card gradients, Cinzel headings. Each team's color is an accent only (crest
  ring, name, left border on the scoreboard), never a background.
- **Two modes, picked first on the create screen.** "With a host" (a quizmaster
  reads aloud and runs the buzzer) and "No host" (multiple choice on every
  phone, app keeps score). Mode is the first choice because it changes
  everything else on the screen.
- **The quizmaster does not play for a team** — they see every answer. Taking
  over hosting mid-game removes you from your team for the same reason.
- **Teams: one phone per team or a phone each.** Joining is QR/link then name,
  then pick or start a team. Anyone on a team can buzz or answer for it; the
  first buzz or first answer from the team is the team's.
- **Buzzers stay locked until the host taps "Open buzzers".** Tapping early
  shakes the button, shows "Too early!" and ignores taps on that phone for one
  second — a false-start penalty, enforced on the phone only.
- **Buzz on pointerdown, not click.** Click fires on release, which is slower
  than most buzzer races are decided by.
- **Wrong answer reopens the buzzers straight away** for the teams that are
  still in; the host does not have to re-read. When every team has missed,
  the answer is revealed automatically.
- **Themed rounds: the round count follows the picked categories**, so every
  category chosen actually comes up. The summary warns if the host lowers the
  rounds below the number of categories.
- **Host mode questions can be hidden from phones** ("Show questions on
  players' phones", on by default) for a pure-buzzer game.
- **No penalty for wrong answers** in either mode — it is a party game.
- Rejected for now: sounds (autoplay rules make them unreliable on iOS), a
  separate TV/big-screen view.

## 2026-12-19 — First-time pass: rounds & timing folded away

**Change:** Rounds, questions per round, round style, answer time and "show
questions on phones" sit behind a "⚙ Rounds & timing" toggle on the New Quiz
screen. The summary line ("24 questions · about 17 min") stays visible. Defaults
unchanged.

## 2026-12-26 — One Phone (pass around) (#42)

**Change:** A third button on the Trivia home, "One Phone (pass around)",
following Imposter's pass-and-play. Setup is names (1–8 players or teams),
questions each (3 / 5 / 10, default 5) and categories (all on, folded behind
a "🎲 Categories: all" toggle so Start stays on the first screen). Each
question goes to the next name in turn: a "Pass the phone to …" card, then the
question with A–D, then the answer at once and Next. 100 points a right
answer.
**Deliberately left out:** a timer and a speed bonus (one person answers at a
time, so there is no race), stealing a missed question, rounds. With one
player the pass card is skipped.
## 2026-12-26 — Difficulty picker (#43)

**Change:** New Quiz screen has a "Difficulty" row under the categories:
😊 Easy · 🎲 Both · 🔥 Hard, big buttons, always visible (not folded under
"Rounds & timing", since it's a main choice). Default is Both, which is the old mix.
Each category has about 7–8 questions tagged hard; the rest count as easy. If
a round can't be filled at the picked level, it tops up with the other level
rather than getting shorter. The lobby summary says "🔥 hard questions" /
"😊 easy questions" when one is picked.
