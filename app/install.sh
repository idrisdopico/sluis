#!/bin/sh
# Builds Sluis.app and puts it in /Applications, replacing an earlier copy.
set -e
cd "$(dirname "$0")/.."

pnpm build
# The real overlay page has to show the steps; a broken one never reaches /Applications.
SLUIS_SMOKE=overlay pnpm exec electron .
pnpm exec electron-packager . Sluis \
  --platform=darwin \
  --out=dist/package \
  --overwrite \
  --icon=app/icon/icon.icns \
  --app-bundle-id=local.sluis.app \
  --extra-resource=dist/main.mjs \
  --ignore='^/(src|test|docs|app|lint-fixtures|\.githooks|\.claude)(/|$)' \
  --ignore='^/dist/package(/|$)' \
  --ignore='^/node_modules(/|$)' \
  --no-prune \
  --quiet

osascript -e 'tell application id "local.sluis.app" to quit' 2>/dev/null || true
for _ in 1 2 3 4 5 6 7 8 9 10; do
  pgrep -f '/Applications/Sluis.app/Contents/MacOS/Sluis' >/dev/null || break
  sleep 0.5
done
rm -rf /Applications/Sluis.app
ditto dist/package/Sluis-darwin-*/Sluis.app /Applications/Sluis.app
open /Applications/Sluis.app
echo "Installed and started /Applications/Sluis.app"
