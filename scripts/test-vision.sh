#!/usr/bin/env bash
# Vision service lint and tests. Uses VISION_VENV, the repo's own .venv, or a new one.
cd "$(dirname "$0")/../services/vision" || exit 1
V=${VISION_VENV:-$([ -d /opt/vision-venv ] && echo /opt/vision-venv || echo .venv)}
[ -x "$V/bin/python" ] || { python3 -m venv "$V" && "$V/bin/pip" install -q -r requirements-dev.txt; }
"$V/bin/python" -m ruff check . && "$V/bin/python" -m pytest -q
