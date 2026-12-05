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
out=$(node --test tests/*.test.mjs 2>&1) || fail=1
echo "$out" | grep -E "^# (pass|fail)|^not ok"
for b in webkit chromium; do node tests/e2e.mjs http://127.0.0.1:8731 $b | grep -E "FAIL|passed" || fail=1; done
node tests/e2e-sw.mjs | grep -E "^(ok|FAIL|not)" || fail=1
node tests/e2e-mobile.mjs http://127.0.0.1:8731 || fail=1
node tests/e2e-features.mjs http://127.0.0.1:8731 || fail=1
node tests/e2e-legacy.mjs http://127.0.0.1:8732 http://127.0.0.1:8731 | grep -E "^(ok|FAIL)|Error" || fail=1
[ -n "$started" ] && kill $started
[ $fail = 0 ] && echo "ALL TESTS PASSED" || echo "SOMETHING FAILED"
exit $fail
