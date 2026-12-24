#!/usr/bin/env bash
# TC-ONP-01 in a real browser with the network removed: only the machine's own loopback exists. Needs root and a build.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
export E2E_ONPREM=1 E2E_PORT=3190 E2E_DIR=/tmp/hiq-e2e-offline
cd "$ROOT/apps/web"
# Bring loopback up without needing the iproute2 package.
LO="import fcntl,socket,struct; s=socket.socket(); fcntl.ioctl(s, 0x8914, struct.pack('16sH14x', b'lo', 0x49))"
export LO
unshare -n bash -c 'python3 -c "$LO" && ! curl -sm 3 https://1.1.1.1 >/dev/null && echo "No internet inside this test" && npx playwright test e2e-offline --config playwright.offline.config.ts --output /tmp/hiq-e2e-out-offline'
