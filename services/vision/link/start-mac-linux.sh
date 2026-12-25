#!/usr/bin/env bash
# Installs what is needed into this folder the first time, then runs the camera link and restarts it if it stops.
cd "$(dirname "$0")" || exit 1
if [ ! -f .venv/ready ]; then
  command -v python3 >/dev/null && python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || { echo "Python 3.10 or newer is needed: https://www.python.org/downloads/"; exit 1; }
  echo "Preparing the camera link. This takes a few minutes the first time."
  python3 -m venv .venv && .venv/bin/python -m pip install -q --disable-pip-version-check -r requirements.txt || { echo "The download did not finish. Check the internet and start again."; exit 1; }
  touch .venv/ready
fi
while true; do
  .venv/bin/python -m app.link; code=$?
  case $code in 0|2|3) exit $code;; esac
  echo "Stopped unexpectedly. Starting again in 10 seconds."; sleep 10
done
