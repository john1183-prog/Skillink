#!/usr/bin/env bash
# Everything CI runs, except what needs Firefox or WebKit, as one chained gate for use while GitHub Actions is unavailable (Dec 2026):
#   bash scripts/verify-local.sh              all of it, in order (about 10 minutes)
#   bash scripts/verify-local.sh node flows   only these steps, for a sandbox that stops a command after 5 minutes
# Steps: node (check, tests, build, budget, exam gates), flows, content, staff, hire, learning, exam, share, pages, webcrypto.
# It stops at the first failure and prints why. Not covered, and left to CI once it works again: tools/pages.py firefox webkit,
# tools/webcrypto.py firefox webkit, tools/rtt.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
BAD='^FAIL |FAILURES: [^n]|[1-9][0-9]* failure\(s\)|Traceback'
tool() {
  local out code=0; out="$(python3 "tools/$1.py" "${@:2}" 2>&1)" || code=$?
  if [ "$code" -ne 0 ] || echo "$out" | grep -qE "$BAD"; then { echo "$out" | grep -E "$BAD|rror" || echo "$out" | tail -5; } | head -12; echo "tools/$1.py FAILED (exit $code)"; exit 1; fi
  echo "tools/$1.py ok ($(echo "$out" | grep -c '^PASS') checks)"   # webcrypto prints no PASS lines: it reports by exit code
}
node_steps() {
  node scripts/check.js | tail -1
  node --test 2>&1 | tee /tmp/verify-node-test.txt | grep -E "^# (tests|pass|fail|todo)" | tr '\n' ' '; echo
  grep -q "^# fail 0" /tmp/verify-node-test.txt || { echo "node --test FAILED"; exit 1; }
  node scripts/stamp.js >/dev/null && node scripts/budget.js | head -1
  node --no-warnings tools/exam-gates.mjs all | tail -1
}
steps=("$@"); [ ${#steps[@]} -gt 0 ] || steps=(node flows content staff hire learning exam share pages webcrypto)
for s in "${steps[@]}"; do
  echo "== $s"
  case "$s" in node) node_steps ;; webcrypto) tool webcrypto chromium ;; *) tool "$s" ;; esac
done
echo "verify-local: ${steps[*]} green (Chromium only)"
