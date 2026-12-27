#!/usr/bin/env bash
# The 173 suites of the prototype, on the files of this version. They expect everything in one folder, so one is made for them.
set -e
root="$(cd "$(dirname "$0")/.." && pwd)"; t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
cp -r "$root/checks/original/." "$t/"; cp "$root"/flowcraft/web/*.html "$root"/flowcraft/web/*.js "$root"/later/*.js "$t/"
cd "$t/tests" && bash run.sh
