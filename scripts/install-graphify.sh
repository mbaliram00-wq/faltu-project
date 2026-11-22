#!/usr/bin/env bash
# Install the optional Graphify developer CLI in an isolated uv tool environment.
# The project-scoped OpenCode skill is already versioned under .opencode/skills.
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

if [[ ! -f .opencode/skills/graphify/SKILL.md ]]; then
  echo "Graphify OpenCode skill is missing; pull the integration branch first." >&2
  exit 1
fi

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required. Install uv from https://docs.astral.sh/uv/ and rerun." >&2
  exit 1
fi

# Pin the local CLI to the version corresponding to the vendored skill.
uv tool install --upgrade 'graphifyy==0.9.115'

if command -v graphify >/dev/null 2>&1; then
  graphify --version
else
  echo "uv installed Graphify, but graphify is not on PATH. Run 'uv tool update-shell', restart your shell, then run 'graphify --version'."
fi

echo "OpenCode skill present: .opencode/skills/graphify/SKILL.md"
