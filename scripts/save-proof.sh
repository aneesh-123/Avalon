#!/usr/bin/env bash
# save-proof.sh N STEP — keep proof of a factory step for the owner's posts.
# Draws the change's story card (story-card.js) and saves it, with a line in
# that change's PROOF.md and the archive index, on the factory-screenshots
# branch. Nothing there is ever deleted, approved or rejected alike.
# Needs: GH_TOKEN (push access), Playwright's Chromium. Never fails the job.
set -u
N="$1"; STEP="$2"
WHEN=$(date -u +%Y-%m-%dT%H%M%SZ)
FACTORY_GITHUB_TOKEN="${FACTORY_GITHUB_TOKEN:-$GH_TOKEN}" FACTORY_REPO="$GITHUB_REPOSITORY" \
  node scripts/story-card.js --issue="$N" --out=/tmp/story.png --json=/tmp/story.json || { echo "No story card for #$N"; exit 0; }
TITLE=$(node -e "console.log(require('/tmp/story.json').title)")
W=/tmp/proof-$$
for try in 1 2 3; do
  rm -rf "$W"; git worktree prune
  if git ls-remote --exit-code origin factory-screenshots >/dev/null; then
    git fetch -q origin factory-screenshots && git worktree add -q -B proof-tmp-$$ "$W" FETCH_HEAD
  else
    git worktree add -q --orphan -b proof-tmp-$$ "$W"
  fi
  D="$W/issue-$N"; mkdir -p "$D"
  F="story-$WHEN-$STEP.png"; cp /tmp/story.png "$D/$F"
  [ -f "$D/PROOF.md" ] || printf '# #%s %s\n\nEvery step of this change, oldest first.\n\n' "$N" "$TITLE" > "$D/PROOF.md"
  printf -- '- **%s** · %s\n\n  ![%s](%s)\n\n' "$STEP" "$WHEN" "$STEP" "$F" >> "$D/PROOF.md"
  [ -f "$W/README.md" ] || printf '# Software factory proof\n\nOne folder per change. Each has PROOF.md with a picture of every step.\n\n' > "$W/README.md"
  printf -- '- %s · [#%s %s](issue-%s/PROOF.md) · %s\n' "$WHEN" "$N" "$TITLE" "$N" "$STEP" >> "$W/README.md"
  (cd "$W" && git add -A && git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
     commit -q -m "Proof: #$N $STEP" && git push -q origin "HEAD:factory-screenshots") && { echo "✓ proof saved for #$N ($STEP)"; break; }
  sleep $((try * 5))
done
git worktree remove --force "$W" 2>/dev/null; git branch -D proof-tmp-$$ >/dev/null 2>&1
exit 0
