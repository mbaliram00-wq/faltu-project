#!/bin/sh
# Flatten monolith deps into /app for Docker runtime
set -e

# Extract production deps, filtering workspace: protocol
node -e "
const p = require('/app/monolith-pkg.json');
const deps = {};
for (const [k,v] of Object.entries(p.dependencies || {})) {
  if (!v.startsWith('workspace:')) deps[k] = v;
}
const f = { name: 'monolith', version: '1', private: true, dependencies: deps };
require('fs').writeFileSync('/app/flat-pkg.json', JSON.stringify(f));
" && cp /app/flat-pkg.json /app/package.json

npm install --omit=dev
rm -f /app/package.json /app/package-lock.json /app/flat-pkg.json /app/monolith-pkg.json

# Copy workspace package dist into node_modules
mkdir -p /app/node_modules/@faltu
for pkg in /app/packages/modules/*/package.json /app/packages/*/package.json; do
  [ -f "$pkg" ] || continue
  name=$(node -e "console.log(require('$pkg').name)")
  shortname=$(echo "$name" | sed 's|@faltu/||')
  dir=$(dirname "$pkg")
  target_dir="/app/node_modules/@faltu/$shortname"
  rm -rf "$target_dir"
  mkdir -p "$target_dir/dist"
  cp "$pkg" "$target_dir/package.json"
  if [ -d "$dir/dist" ]; then
    cp -r "$dir/dist/"* "$target_dir/dist/" 2>/dev/null || true
  fi
done
