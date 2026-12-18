# Floorplan has no dependencies, so this file gives none to the repo: it puts
# what .sandcastle/main.mts imports under node_modules/, which .gitignore
# ignores, and writes no lockfile. Run it once per checkout, after a clone:
#
#   sh .sandcastle/setup.sh && npm run sandcastle
#
# Until the Sandcastle fork has an npm release, it is installed from its
# checkout beside this repo (../sandcastle, built with `npm run build` there).
# Then replace `file:../sandcastle` below with
# `@ai-hero/sandcastle@npm:@cachemoney/sandcastle@<version>`, which installs
# the fork under upstream's name so nothing else changes.
set -eu
cd "$(dirname "$0")/.."
npm install --no-save --package-lock=false --legacy-peer-deps --no-audit --no-fund \
  file:../sandcastle 'tsx@^4.21.0' 'zod@^4'
