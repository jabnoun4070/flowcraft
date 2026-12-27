#!/usr/bin/env bash
# Run every test. Pure logic only — no browser or network needed.
cd "$(dirname "$0")"
pass=0; fail=0
for f in *.test.mjs; do
  echo "── $f"
  if node "$f" 2>&1 | tee /tmp/_t | tail -1 | grep -q "0 failed"; then
    pass=$((pass+1))
  else
    tail -3 /tmp/_t; fail=$((fail+1))
  fi
done
echo
echo "$pass suites passed, $fail failed"
[ "$fail" -eq 0 ]
