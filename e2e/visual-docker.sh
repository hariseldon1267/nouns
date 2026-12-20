#!/usr/bin/env bash
# Runs the visual specs (specs/visual.spec.ts) inside the same Playwright Docker
# image CI uses, so screenshots render with the same fonts as the committed
# baselines. Extra arguments go to `playwright test`, e.g. --update-snapshots.
#
# Uses the host's node_modules (same Linux x64), runs as your user so files it
# writes (mobile/dist, test-results, new baselines) stay yours, and shares the
# host network, so a stack left running by `npm run e2e:stack` is reused.
# The MongoDB binary cache is mounted outside $HOME: a mount under it makes
# Docker create $HOME as root, and then Expo can't write ~/.expo.
set -euo pipefail

cd "$(dirname "$0")/.."
IMAGE="mcr.microsoft.com/playwright:v$(node -p 'require("@playwright/test/package.json").version')-noble"
mkdir -p "$HOME/.cache/mongodb-binaries"

exec docker run --rm --init --ipc=host --network host \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp/home -e E2E_VISUAL=1 -e E2E_STACK_LOGS \
  -e MONGOMS_DOWNLOAD_DIR=/mongodb-binaries \
  -v "$PWD:/work" -w /work \
  -v "$HOME/.cache/mongodb-binaries:/mongodb-binaries" \
  "$IMAGE" \
  npx playwright test --project=chromium --project=mobile-chrome --grep @visual "$@"
