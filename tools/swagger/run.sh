#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
python_bin=.local/swagger/venv/bin/python
if [[ ! -x "$python_bin" ]]; then python_bin=python3; fi
exec "${CAFE_PYTHON:-$python_bin}" tools/swagger/main.py "$@"
