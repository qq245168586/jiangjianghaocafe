#!/usr/bin/env bash
# Test credentials are available only in an interactive SSH terminal.
set -euo pipefail
if [[ ! -t 1 ]]; then
  printf 'Please use an interactive terminal.\n' >&2
  exit 1
fi
exec ssh -o StrictHostKeyChecking=yes "${CAFE_TEST_HOST:-cafe}" \
  "sed -n -e 's/^CAFE_ADMIN_PASSWORD=/admin   /p' -e 's/^CAFE_SALES_PASSWORD=/sales   /p' -e 's/^CAFE_ORDER_PASSWORD=/orders  /p' /etc/jiangjianghao-test.env"
