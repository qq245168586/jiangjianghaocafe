#!/usr/bin/env bash
set -euo pipefail
exec ssh -NT -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes \
  -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -L 127.0.0.1:8000:127.0.0.1:8000 "${CAFE_TEST_HOST:-cafe}"
