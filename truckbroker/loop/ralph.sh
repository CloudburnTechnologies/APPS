#!/usr/bin/env bash
# Short Ralph loop: runs Claude Code headless on one phase, max 3 CHECK/ACT rounds.
# Usage: loop/ralph.sh "9 Direct Freight tile"
# Needs the `claude` CLI signed in. Only use on phases marked "Loop: yes" in docs/WORKFLOW.md.
set -euo pipefail
cd "$(dirname "$0")/.."
PHASE="${1:?usage: loop/ralph.sh \"<phase number and name>\"}"
MAX_ROUNDS=3

if grep -q "^- FROZEN" loop-log.md 2>/dev/null && [[ "${REOPEN:-}" != "1" ]]; then
  echo "Loops are frozen. Say \"reopen loop for <feature>\" and rerun with REOPEN=1."; exit 1
fi

for ROUND in $(seq 1 $MAX_ROUNDS); do
  echo "=== Phase $PHASE · round $ROUND/$MAX_ROUNDS ==="
  PROMPT="$(sed -e "s/{{PHASE}}/$PHASE/g" -e "s/{{ROUND}}/$ROUND/g" loop/PROMPT.md)"
  OUT="$(claude -p "$PROMPT" --permission-mode acceptEdits 2>&1 | tee /dev/stderr)"
  RESULT="$(printf '%s\n' "$OUT" | grep -Eo 'LOOP: (PASS|NO-GAIN|BLOCKED.*|CONTINUE)' | tail -1 || true)"
  case "$RESULT" in
    "LOOP: PASS") echo "PASS on round $ROUND. Waiting for approval."; exit 0 ;;
    "LOOP: NO-GAIN"*) echo "Stopped early: no score improved. See loop-log.md."; exit 2 ;;
    "LOOP: BLOCKED"*) echo "Stopped: $RESULT"; exit 3 ;;
    *) ;;
  esac
done
echo "CAP reached ($MAX_ROUNDS rounds) without PASS. Report in loop-log.md; do not keep looping."
exit 4
