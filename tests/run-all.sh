#!/bin/sh
# Runs every test. Needs Playwright in ~/Code/test-tools (see README) and
# serves public/ and legacy/ on 8731 and 8732 for the browser tests.
cd "$(dirname "$0")/.." || exit 1
export PW_FROM="${PW_FROM:-$HOME/Code/test-tools/}"
started=""
for pair in "8731 public" "8732 legacy"; do
  set -- $pair
  if ! curl -s -o /dev/null "http://127.0.0.1:$1/"; then
    python3 -m http.server "$1" --bind 127.0.0.1 --directory "$2" >/dev/null 2>&1 &
    started="$started $!"
  fi
done
sleep 1
fail=0
# run a test, show only its result lines, and count it as failed if it exits
# non-zero or prints a FAIL / not ok line
run() {
  out=$("$@" 2>&1); code=$?
  echo "$out" | grep -E "^(ok|FAIL|not ok)|^# (pass|fail)|passed|failed|Error" | grep -v "^ok   " || true
  echo "$out" | grep -qE "^FAIL|^not ok" && code=1
  [ $code = 0 ] || { echo "  ^ FAILED: $*"; fail=1; }
}
run node --test tests/*.test.mjs
for b in webkit chromium; do run node tests/e2e.mjs http://127.0.0.1:8731 $b; done
run node tests/e2e-sw.mjs
run node tests/e2e-mobile.mjs http://127.0.0.1:8731
run node tests/e2e-features.mjs http://127.0.0.1:8731
run node tests/e2e-legacy.mjs http://127.0.0.1:8732 http://127.0.0.1:8731
[ -n "$started" ] && kill $started
[ $fail = 0 ] && echo "ALL TESTS PASSED" || echo "SOMETHING FAILED"
exit $fail
