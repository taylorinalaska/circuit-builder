#!/bin/sh
# Runs every test file at the same time. Usage: sh test/all.sh
cd "$(dirname "$0")/.." && node --test --test-reporter=spec test/*.test.js 2>&1 | grep -E "✖|ℹ (tests|pass|fail|duration)|Error|got " | sort | uniq
